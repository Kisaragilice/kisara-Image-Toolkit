"""NCNN background-removal engine with Vulkan GPU acceleration and CPU fallback.

ncnn is used instead of ONNX Runtime because its PyPI wheel supports Vulkan.
On an AMD host this runs on the same Mesa RADV stack as the Real-ESRGAN
upscaler instead of being pinned to the CPU. If no usable hardware Vulkan
device is present (for example Mesa lavapipe or a CPU-only container) the exact
same network runs on the CPU.

The models are pre-converted during the Docker build by
``backend/docker/prepare-removal-model.py``; a JSON sidecar next to each
``.param``/``.bin`` pair records the tensor names and pre-processing values.
"""

from __future__ import annotations

import contextlib
import json
import os
import sys
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image

from ..config import get_settings
from .common import ProcessingError

# Vulkan devices whose names match these are software rasterizers. They work,
# but they are far slower than the CPU path, so ``auto`` skips them.
_SOFTWARE_DEVICE_HINTS = ("llvmpipe", "lavapipe", "swiftshader", "software")


def model_dir() -> Path:
    return Path(os.getenv("REMOVAL_MODEL_DIR", "/opt/removal/models"))


@lru_cache(maxsize=16)
def load_meta(model: str) -> dict:
    path = model_dir() / f"{model}.json"
    if not path.exists():
        raise ProcessingError(
            f"Background-removal model '{model}' is not installed. "
            "Rebuild the backend image for this REMOVAL_MODEL."
        )
    try:
        return json.loads(path.read_text())
    except Exception as exc:  # pragma: no cover - corrupt image
        raise ProcessingError(f"Could not read model metadata '{path}': {exc}") from exc


def _is_software_device(name: str) -> bool:
    lowered = name.lower()
    return any(hint in lowered for hint in _SOFTWARE_DEVICE_HINTS)


@contextlib.contextmanager
def _quiet_stdio():
    """Silence ncnn's C-level device dump while probing Vulkan.

    ``create_gpu_instance`` prints several lines per device directly to stdout.
    They are useful on a desktop but noise in worker logs.
    """
    try:
        sys.stdout.flush()
        sys.stderr.flush()
        fds = (sys.stdout.fileno(), sys.stderr.fileno())
    except Exception:  # pragma: no cover - non-file stdout
        yield
        return

    devnull = os.open(os.devnull, os.O_WRONLY)
    saved: list[tuple[int, int]] = []
    try:
        for fd in fds:
            saved.append((fd, os.dup(fd)))
            os.dup2(devnull, fd)
        yield
    finally:
        for fd, duplicate in saved:
            os.dup2(duplicate, fd)
            os.close(duplicate)
        os.close(devnull)


@lru_cache(maxsize=1)
def _hardware_vulkan() -> tuple[bool, str]:
    """Return whether a non-software Vulkan device is available, and its name."""
    try:
        import ncnn  # type: ignore
    except Exception:
        return False, ""

    count = 0
    name = ""
    try:
        with _quiet_stdio():
            ncnn.create_gpu_instance()
            count = int(ncnn.get_gpu_count())
            if count > 0:
                info = ncnn.get_gpu_device(0).info()
                name = str(info.device_name())
    except Exception:
        return False, ""
    if count > 0 and name and not _is_software_device(name):
        return True, name
    return False, name


def select_device() -> str:
    """Resolve the inference device: ``vulkan`` or ``cpu``."""
    mode = get_settings().removal_device
    if mode == "cpu":
        return "cpu"
    if mode == "vulkan":
        return "vulkan"
    return "vulkan" if _hardware_vulkan()[0] else "cpu"


def removal_status() -> dict:
    settings = get_settings()
    try:
        load_meta(settings.removal_model)
        import ncnn  # type: ignore  # noqa: F401

        available = True
    except Exception:
        available = False
    device = select_device()
    return {
        "available": available,
        "engine": "ncnn-vulkan" if device == "vulkan" else "ncnn-cpu",
        "model": settings.removal_model,
        "device": device,
        "providers": ["Vulkan"] if device == "vulkan" else ["CPU"],
        "model_dir": str(model_dir()),
        "queue": "gpu",
    }


_nets: dict[tuple[str, str], tuple[object, dict]] = {}


def _get_net(model: str, device: str):
    key = (model, device)
    cached = _nets.get(key)
    if cached is not None:
        return cached

    import ncnn  # type: ignore

    meta = load_meta(model)
    settings = get_settings()
    if device == "vulkan":
        # Net creation needs an initialised Vulkan instance. This is a no-op if
        # the device probe already created one.
        try:
            with _quiet_stdio():
                ncnn.create_gpu_instance()
        except Exception:
            pass
    net = ncnn.Net()
    net.opt.use_vulkan_compute = device == "vulkan"
    net.opt.num_threads = max(1, settings.removal_threads)
    if device == "vulkan":
        try:
            net.opt.gpu_index = 0
        except Exception:  # pragma: no cover - older wheel
            pass

    param = model_dir() / f"{model}.param"
    weights = model_dir() / f"{model}.bin"
    if not param.exists() or not weights.exists():
        raise ProcessingError(
            f"Background-removal weights for '{model}' are missing. "
            "Rebuild the backend image."
        )
    if net.load_param(str(param)) != 0:
        raise ProcessingError(f"ncnn could not load '{param.name}'.")
    if net.load_model(str(weights)) != 0:
        raise ProcessingError(f"ncnn could not load '{weights.name}'.")
    _nets[key] = (net, meta)
    return net, meta


def _preprocess(image: Image.Image, meta: dict) -> tuple[np.ndarray, int]:
    size = int(meta["size"])
    array = np.asarray(
        image.convert("RGB").resize((size, size), Image.Resampling.LANCZOS),
        dtype=np.float32,
    )
    array = array / 255.0
    mean = np.asarray(meta["mean"], dtype=np.float32)
    std = np.asarray(meta["std"], dtype=np.float32)
    array = (array - mean) / std
    return np.ascontiguousarray(array.transpose(2, 0, 1), dtype=np.float32), size


def _run_net(net, meta: dict, image: Image.Image) -> np.ndarray:
    import ncnn  # type: ignore

    chw, size = _preprocess(image, meta)
    extractor = net.create_extractor()
    extractor.input(str(meta["input"]), ncnn.Mat(chw))
    ret, output = extractor.extract(str(meta["output"]))
    if ret != 0:
        raise ProcessingError(f"ncnn inference failed (code {ret}).")

    raw = np.asarray(output, dtype=np.float32).reshape(size, size)
    low = float(raw.min())
    high = float(raw.max())
    if not np.isfinite(raw).all():
        raise ProcessingError("ncnn returned a non-finite mask.")
    if high - low < 1e-6:
        # A single flat value means the network saw no foreground; return an
        # empty mask rather than dividing by zero.
        return np.zeros((size, size), dtype=np.float32)
    return np.clip((raw - low) / (high - low), 0.0, 1.0)


def predict_mask(image: Image.Image) -> tuple[np.ndarray, str]:
    """Return a 0..1 mask at the model resolution and the device actually used."""
    model = get_settings().removal_model
    device = select_device()
    try:
        net, meta = _get_net(model, device)
        return _run_net(net, meta, image), device
    except Exception:
        if device != "vulkan":
            raise
        # A Vulkan shader/driver failure should fall back to the CPU instead of
        # failing the job. The CPU network is identical.
        net, meta = _get_net(model, "cpu")
        return _run_net(net, meta, image), "cpu"


def resize_mask(prob: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    """Resize a soft mask to the target ``(width, height)``."""
    import cv2  # type: ignore

    width, height = size
    if prob.shape == (height, width):
        return prob.astype(np.float32, copy=False)
    interpolation = cv2.INTER_AREA if prob.shape[1] > width else cv2.INTER_CUBIC
    return cv2.resize(prob, (width, height), interpolation=interpolation)


def _component_cleanup(
    alpha: np.ndarray,
    min_area_ratio: float = 0.0002,
    max_hole_ratio: float = 0.001,
) -> np.ndarray:
    """Drop tiny foreground specks and fill small enclosed holes."""
    import cv2  # type: ignore

    height, width = alpha.shape
    total = height * width
    binary = (alpha >= 0.5).astype(np.uint8)
    if binary.sum() == 0:
        return alpha

    output = alpha.copy()
    min_area = max(8, int(total * min_area_ratio))
    max_hole = max(16, int(total * max_hole_ratio))

    count, labels, stats, _ = cv2.connectedComponentsWithStats(binary, connectivity=8)
    if count > 1:
        areas = stats[1:, cv2.CC_STAT_AREA]
        keep = [index + 1 for index, area in enumerate(areas) if area >= min_area]
        if not keep:
            keep = [1 + int(np.argmax(areas))]
        drop = np.ones(count, dtype=bool)
        drop[0] = False
        drop[keep] = False
        if drop.any():
            speckles = np.isin(labels, np.nonzero(drop)[0]).astype(np.uint8)
            # Grow slightly so the soft halo around a speck is removed too.
            speckles = cv2.dilate(speckles, np.ones((3, 3), np.uint8), iterations=2)
            output[speckles == 1] = 0.0

    holes = (binary == 0).astype(np.uint8)
    hole_count, hole_labels, hole_stats, _ = cv2.connectedComponentsWithStats(
        holes, connectivity=4
    )
    filled = np.zeros_like(binary)
    for index in range(1, hole_count):
        x, y, hole_w, hole_h, area = hole_stats[index]
        touches_border = (
            x == 0 or y == 0 or x + hole_w >= width or y + hole_h >= height
        )
        if not touches_border and area <= max_hole:
            filled[hole_labels == index] = 1
    if filled.any():
        output[filled == 1] = 1.0

    return output


def refine_alpha(prob: np.ndarray, alpha_matting: bool = True) -> np.ndarray:
    """Tidy a raw 0..1 mask: contrast, despeckle, hole-fill and optional feather."""
    import cv2  # type: ignore

    alpha = np.clip((prob.astype(np.float32) - 0.02) / 0.96, 0.0, 1.0)
    alpha = _component_cleanup(alpha)
    if alpha_matting:
        height, width = alpha.shape
        sigma = max(0.5, min(height, width) / 1500.0)
        alpha = cv2.GaussianBlur(alpha, (0, 0), sigmaX=sigma, sigmaY=sigma)
        # Keep the transition narrow after the blur so edges stay crisp.
        alpha = np.clip((alpha - 0.5) * 1.15 + 0.5, 0.0, 1.0)
    return alpha


def remove_background(
    image: Image.Image, alpha_matting: bool
) -> tuple[np.ndarray, str]:
    """Return an 8-bit alpha channel for ``image`` and the device used."""
    prob, device = predict_mask(image)
    full = resize_mask(prob, image.size)
    alpha = refine_alpha(full, alpha_matting)
    return np.clip(alpha * 255.0, 0, 255).round().astype(np.uint8), device
