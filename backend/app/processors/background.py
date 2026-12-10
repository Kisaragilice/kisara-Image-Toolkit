"""Server-side AI background removal using a small U^2-Net model.

The model is executed with ONNX Runtime through the `rembg` package. The
lightweight `u2netp` checkpoint is baked into the Docker image so jobs never
need to download anything at request time.

ONNX Runtime has no Vulkan execution provider. On AMD Linux hosts the model
therefore runs on the CPU, while the Real-ESRGAN upscaler still uses the AMD
GPU through Vulkan. If a ROCm/CUDA ONNX Runtime build is installed, the session
automatically prefers that provider and reports the device in the job result.
"""

from __future__ import annotations

import os
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

from ..config import get_settings
from ..schemas import JobOptions
from .common import JobCanceled, ProcessingError, ProgressCallback, save_array

_session = None
_session_device = "cpu"


def _providers() -> tuple[list[str], str]:
    """Return available ONNX providers (best first) and a device label."""
    try:
        import onnxruntime as ort  # type: ignore
    except Exception:  # pragma: no cover - dependency missing
        return [], "cpu"

    available = set(ort.get_available_providers())
    if "ROCMExecutionProvider" in available:
        return ["ROCMExecutionProvider", "CPUExecutionProvider"], "rocm"
    if "CUDAExecutionProvider" in available:
        return ["CUDAExecutionProvider", "CPUExecutionProvider"], "cuda"
    return ["CPUExecutionProvider"], "cpu"


def removal_status() -> dict:
    settings = get_settings()
    try:
        import rembg  # type: ignore  # noqa: F401
        installed = True
    except Exception:  # pragma: no cover - dependency missing
        installed = False
    providers, device = _providers()
    return {
        "available": installed,
        "engine": "rembg-u2netp",
        "model": settings.removal_model,
        "device": device,
        "providers": providers,
        "model_dir": os.getenv("U2NET_HOME", "/opt/rembg"),
    }


def _get_session():
    global _session, _session_device
    if _session is not None:
        return _session
    try:
        from rembg import new_session  # type: ignore
    except Exception as exc:  # pragma: no cover - dependency missing
        raise ProcessingError(
            "Server background removal is not installed in this image. "
            "Rebuild the backend image."
        ) from exc

    settings = get_settings()
    providers, device = _providers()
    try:
        _session = new_session(settings.removal_model, providers=providers or None)
    except Exception as exc:
        raise ProcessingError(
            f"Could not load background-removal model '{settings.removal_model}': {exc}"
        ) from exc
    _session_device = device
    return _session


def process_background_removal(
    source_path: Path,
    output_path: Path,
    options: JobOptions,
    progress: ProgressCallback,
    is_canceled,
) -> dict:
    settings = get_settings()
    started = time.monotonic()
    if options.format not in {"png", "webp"}:
        raise ProcessingError("Background removal supports transparent PNG or WebP output.")

    if is_canceled():
        raise JobCanceled("Background removal cancelled.")

    progress(5, "Loading image")
    try:
        with Image.open(source_path) as image:
            image.load()
            image = ImageOps.exif_transpose(image).convert("RGBA")
    except Exception as exc:
        raise ProcessingError(f"Could not read the uploaded image: {exc}") from exc

    if max(image.size) > settings.removal_max_input_side:
        raise ProcessingError(
            f"Image is too large for background removal ({image.width}x{image.height}). "
            f"The limit is {settings.removal_max_input_side}px on the longest side."
        )

    if is_canceled():
        raise JobCanceled("Background removal cancelled.")

    progress(15, "Loading AI model")
    session = _get_session()

    if is_canceled():
        raise JobCanceled("Background removal cancelled.")

    progress(30, "Removing background")
    try:
        from rembg import remove  # type: ignore

        cutout = remove(
            image,
            session=session,
            alpha_matting=bool(options.alpha_matting),
            alpha_matting_foreground_threshold=240,
            alpha_matting_background_threshold=10,
            alpha_matting_erode_size=8,
        )
    except Exception as exc:
        raise ProcessingError(f"Background removal failed: {exc}") from exc

    if is_canceled():
        raise JobCanceled("Background removal cancelled.")

    progress(88, "Encoding transparent output")
    cutout = cutout.convert("RGBA")
    array = np.array(cutout)
    rgb = np.ascontiguousarray(array[:, :, :3])
    alpha = np.ascontiguousarray(array[:, :, 3])
    save_array(rgb, alpha, output_path, options.format, options.quality)

    return {
        "output": str(output_path),
        "width": int(cutout.width),
        "height": int(cutout.height),
        "format": options.format,
        "engine": "rembg-u2netp",
        "model": settings.removal_model,
        "device": _session_device,
        "elapsed_ms": int((time.monotonic() - started) * 1000),
    }
