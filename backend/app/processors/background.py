"""Server-side AI background removal using NCNN (Vulkan GPU or CPU).

The rembg ISNet/U^2-Net checkpoint is converted to ncnn during the Docker
build. ncnn's Vulkan backend runs on the same AMD RADV stack as the
Real-ESRGAN upscaler, so the cutout uses the GPU instead of ONNX Runtime's
CPU-only execution. When no hardware Vulkan device is present the model falls
back to the CPU automatically. The mask is then cleaned up (despeckle, fill
small holes, optional edge feather) before being written as a transparent
PNG/WebP.
"""

from __future__ import annotations

import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

from ..config import get_settings
from ..schemas import JobOptions
from .common import JobCanceled, ProcessingError, ProgressCallback, save_array
from .removal_engine import removal_status, remove_background

__all__ = ["process_background_removal", "removal_status"]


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
    rgb = np.asarray(image.convert("RGB"), dtype=np.uint8)

    if is_canceled():
        raise JobCanceled("Background removal cancelled.")

    progress(30, "Running AI cutout")
    try:
        alpha, device = remove_background(image, bool(options.alpha_matting))
    except JobCanceled:
        raise
    except ProcessingError:
        raise
    except Exception as exc:
        raise ProcessingError(f"Background removal failed: {exc}") from exc

    if is_canceled():
        raise JobCanceled("Background removal cancelled.")

    progress(88, "Encoding transparent output")
    alpha = np.ascontiguousarray(alpha, dtype=np.uint8)
    save_array(rgb, alpha, output_path, options.format, options.quality)

    return {
        "output": str(output_path),
        "width": int(image.width),
        "height": int(image.height),
        "format": options.format,
        "engine": "ncnn-vulkan" if device == "vulkan" else "ncnn-cpu",
        "model": settings.removal_model,
        "device": device,
        "elapsed_ms": int((time.monotonic() - started) * 1000),
    }
