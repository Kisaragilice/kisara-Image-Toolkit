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
import logging
import os
import subprocess
import sys
import tempfile
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

from ..config import get_settings
from .common import ProcessingError

logger = logging.getLogger(__name__)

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


def _birefnet_ready() -> bool:
    """True when the vision.cpp runtime and the BiRefNet weights exist."""
    settings = get_settings()
    return bool(
        settings.removal_birefnet
        and Path(settings.removal_vision_cli).is_file()
        and Path(settings.removal_birefnet_gguf).is_file()
    )


def _run_birefnet(image: Image.Image) -> np.ndarray:
    """Segment with BiRefNet (GGUF) on the Vulkan GPU through ``vision-cli``.

    vision.cpp loads ggml Vulkan backends from the directory next to the
    executable, so ``LD_LIBRARY_PATH`` points at both ``bin`` and ``lib``. The
    mask is written to a temporary PNG to keep the call site simple and avoid
    holding the 420MB model inside the Python process.
    """
    settings = get_settings()
    cli = Path(settings.removal_vision_cli)
    gguf = Path(settings.removal_birefnet_gguf)
    root = cli.parent.parent
    with tempfile.TemporaryDirectory(prefix="kisara-birefnet-") as tmp:
        source = Path(tmp) / "input.png"
        output = Path(tmp) / "mask.png"
        image.convert("RGB").save(source, format="PNG")
        env = os.environ.copy()
        library_path = f"{root / 'bin'}:{root / 'lib'}"
        if env.get("LD_LIBRARY_PATH"):
            library_path = f"{library_path}:{env['LD_LIBRARY_PATH']}"
        env["LD_LIBRARY_PATH"] = library_path
        command = [
            str(cli),
            "birefnet",
            "-m",
            str(gguf),
            "-i",
            str(source),
            "-o",
            str(output),
            "-b",
            "gpu",
        ]
        try:
            result = subprocess.run(
                command,
                capture_output=True,
                text=True,
                timeout=settings.removal_birefnet_timeout,
                env=env,
                check=False,
            )
        except subprocess.TimeoutExpired as exc:
            raise ProcessingError(
                "BiRefNet inference timed out on the Vulkan GPU."
            ) from exc
        if result.returncode != 0 or not output.is_file():
            detail = (result.stderr or result.stdout or "").strip().splitlines()
            tail = detail[-1] if detail else "unknown error"
            raise ProcessingError(f"BiRefNet inference failed: {tail}")
        with Image.open(output) as mask:
            return np.asarray(mask.convert("L"), dtype=np.float32) / 255.0


def removal_status() -> dict:
    settings = get_settings()
    try:
        load_meta(settings.removal_model)
        import ncnn  # type: ignore  # noqa: F401

        available = True
    except Exception:
        available = False
    device = select_device()
    use_birefnet = device == "vulkan" and _birefnet_ready()
    if use_birefnet:
        engine = "birefnet-vulkan"
        model = "birefnet-general"
    else:
        engine = "ncnn-vulkan" if device == "vulkan" else "ncnn-cpu"
        model = settings.removal_model
    return {
        "available": available or _birefnet_ready(),
        "engine": engine,
        "model": model,
        "device": device,
        "providers": ["Vulkan"] if device == "vulkan" else ["CPU"],
        "model_dir": str(model_dir()),
        "queue": "gpu",
        "refinement": "guided-filter",
        "detail_pass": settings.removal_detail_pass,
        "dark_threshold": settings.removal_dark_threshold,
        "alpha_blackpoint": settings.removal_alpha_blackpoint,
        "birefnet": use_birefnet,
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


def _mean_luma(image: Image.Image) -> float:
    gray = np.asarray(image.convert("L"), dtype=np.float32)
    return float(gray.mean() / 255.0)


def _detection_image(image: Image.Image) -> Image.Image:
    """Brighten very dark inputs only for segmentation.

    ISNet can miss a dark body against a dark background. Autocontrast plus a
    mild CLAHE pass recovers those regions; the output image itself is always
    the original, so this only changes the mask.
    """
    settings = get_settings()
    if _mean_luma(image) >= settings.removal_dark_threshold:
        return image
    import cv2  # type: ignore

    auto = ImageOps.autocontrast(image.convert("RGB"), cutoff=1)
    lab = cv2.cvtColor(np.asarray(auto), cv2.COLOR_RGB2LAB)
    lightness, a, b = cv2.split(lab)
    lightness = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(lightness)
    return Image.fromarray(cv2.cvtColor(cv2.merge([lightness, a, b]), cv2.COLOR_LAB2RGB))


def _predict(image: Image.Image):
    """Run the best available network and return mask, device, net and engine."""
    settings = get_settings()
    device = select_device()
    detection = _detection_image(image)

    if device == "vulkan" and _birefnet_ready():
        try:
            return _run_birefnet(detection), device, None, None, "birefnet-vulkan"
        except Exception:
            logger.warning(
                "BiRefNet failed; falling back to ISNet NCNN", exc_info=True
            )

    model = settings.removal_model
    try:
        net, meta = _get_net(model, device)
        return _run_net(net, meta, detection), device, net, meta, "ncnn"
    except Exception:
        if device != "vulkan":
            raise
        # A Vulkan shader/driver failure should fall back to the CPU instead of
        # failing the job. The CPU network is identical.
        logger.warning("Vulkan background removal failed; retrying on CPU", exc_info=True)
        net, meta = _get_net(model, "cpu")
        return _run_net(net, meta, detection), "cpu", net, meta, "ncnn"


def predict_mask(image: Image.Image) -> tuple[np.ndarray, str]:
    """Return a 0..1 mask and the device actually used."""
    prob, device, _, _, _ = _predict(image)
    return prob, device


def resize_mask(prob: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    """Resize a soft mask to the target ``(width, height)``."""
    import cv2  # type: ignore

    width, height = size
    if prob.shape == (height, width):
        return prob.astype(np.float32, copy=False)
    interpolation = cv2.INTER_AREA if prob.shape[1] > width else cv2.INTER_CUBIC
    return cv2.resize(prob, (width, height), interpolation=interpolation)


def _tile_starts(length: int, tile: int, stride: int) -> list[int]:
    if length <= tile:
        return [0]
    starts = list(range(0, length - tile + 1, stride))
    if starts[-1] + tile < length:
        starts.append(length - tile)
    return starts


def _detail_mask(
    image: Image.Image,
    base: np.ndarray,
    net,
    meta: dict,
    device: str,
) -> np.ndarray:
    """Re-run ISNet on native-resolution tiles around the mask boundary.

    The global 1024px pass gives the semantic cutout. This pass only covers the
    boundary band, where thin hair and small structures would otherwise be lost
    when the image is downscaled. It adds detail via a per-pixel max, so it can
    recover missed strands without carving holes in the main subject.
    """
    settings = get_settings()
    if not settings.removal_detail_pass or net is None or meta is None:
        return base

    import cv2  # type: ignore

    height, width = base.shape
    if max(height, width) <= settings.removal_tile:
        return base

    # ISNet always resizes its input to the model resolution, so a tile larger
    # than that only throws away the detail we are trying to recover. Keep the
    # crop at the configured (native) tile size instead of scaling it with the
    # image, and overlap by the configured stride.
    tile = max(256, min(2048, settings.removal_tile))
    stride = max(1, min(tile, settings.removal_tile_stride))
    band_radius = max(8, settings.removal_tile_band)
    binary = (base >= 0.5).astype(np.uint8)
    kernel = np.ones((band_radius * 2 + 1, band_radius * 2 + 1), np.uint8)
    band = cv2.dilate(binary, kernel) - cv2.erode(binary, kernel)
    if not band.any():
        return base

    xs = _tile_starts(width, tile, stride)
    ys = _tile_starts(height, tile, stride)
    candidates = [
        (x0, y0)
        for y0 in ys
        for x0 in xs
        if band[y0 : min(height, y0 + tile), x0 : min(width, x0 + tile)].any()
    ]
    if not candidates or len(candidates) > max(1, settings.removal_max_tiles):
        logger.info(
            "Skipping background-removal detail pass (%s candidate tiles, cap %s)",
            len(candidates),
            settings.removal_max_tiles,
        )
        return base

    detection = _detection_image(image)
    window = np.outer(np.hanning(int(tile)), np.hanning(int(tile))).astype(np.float32)
    window = np.maximum(window, 0.05)
    accumulator = np.zeros((height, width), dtype=np.float32)
    weights = np.zeros((height, width), dtype=np.float32)
    for x0, y0 in candidates:
        x1, y1 = min(width, x0 + tile), min(height, y0 + tile)
        crop = detection.crop((x0, y0, x1, y1))
        try:
            local = resize_mask(_run_net(net, meta, crop), crop.size)
        except Exception:
            if device != "vulkan":
                raise
            logger.warning("Vulkan tile inference failed; keeping global mask", exc_info=True)
            return base
        crop_window = window[: crop.height, : crop.width]
        accumulator[y0:y1, x0:x1] += local * crop_window
        weights[y0:y1, x0:x1] += crop_window

    detail = np.divide(accumulator, weights, out=base.copy(), where=weights > 0)
    return np.where(band > 0, np.maximum(base, detail), base)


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


def _guided_filter(
    guide: np.ndarray, source: np.ndarray, radius: int, epsilon: float
) -> np.ndarray:
    """Edge-aware guided filter (He et al.) using box filters."""
    import cv2  # type: ignore

    kernel = (radius * 2 + 1, radius * 2 + 1)
    guide = guide.astype(np.float32)
    source = source.astype(np.float32)
    mean_guide = cv2.boxFilter(guide, -1, kernel)
    mean_source = cv2.boxFilter(source, -1, kernel)
    corr_guide = cv2.boxFilter(guide * guide, -1, kernel)
    corr_cross = cv2.boxFilter(guide * source, -1, kernel)
    variance = corr_guide - mean_guide * mean_guide
    covariance = corr_cross - mean_guide * mean_source
    a = covariance / (variance + epsilon)
    b = mean_source - a * mean_guide
    mean_a = cv2.boxFilter(a, -1, kernel)
    mean_b = cv2.boxFilter(b, -1, kernel)
    return mean_a * guide + mean_b


def _refine_scales(height: int, width: int) -> tuple[int, int]:
    """Scale the guided-filter radius and edge band with image resolution."""
    scale = max(0.5, min(2.0, min(height, width) / 1080.0))
    radius = max(4, min(24, int(round(16 * scale))))
    band = max(2, min(16, int(round(8 * scale))))
    return radius, band


def refine_alpha(
    prob: np.ndarray,
    alpha_matting: bool = True,
    rgb: np.ndarray | None = None,
) -> np.ndarray:
    """Turn an upscaled probability map into a clean, edge-aligned alpha mask.

    When ``rgb`` is supplied, a guided filter follows the original colour edges
    and the correction is limited to a narrow band around the mask boundary.
    Everything outside that band is snapped to 0/1 so bokeh and background
    textures cannot survive as a translucent haze. Without ``rgb`` this falls
    back to the lightweight blur/cleanup path.
    """
    import cv2  # type: ignore

    prob = np.clip(prob.astype(np.float32), 0.0, 1.0)
    if rgb is None:
        alpha = np.clip((prob - 0.02) / 0.96, 0.0, 1.0)
        alpha = _component_cleanup(alpha)
        if alpha_matting:
            height, width = alpha.shape
            sigma = max(0.5, min(height, width) / 1500.0)
            alpha = cv2.GaussianBlur(alpha, (0, 0), sigmaX=sigma, sigmaY=sigma)
            alpha = np.clip((alpha - 0.5) * 1.15 + 0.5, 0.0, 1.0)
        return alpha

    if not alpha_matting:
        return _component_cleanup(prob)

    height, width = prob.shape
    radius, band = _refine_scales(height, width)
    guide = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32) / 255.0
    smooth = _guided_filter(guide, prob, radius, 1e-3)
    # Unsharp the soft transition slightly so hair keeps a crisp core.
    smooth = smooth + 0.4 * (smooth - cv2.GaussianBlur(smooth, (0, 0), radius / 2))
    # Remove low-alpha fringe that would otherwise read as a halo. Background
    # pixels the network mislabels as faint foreground are pushed fully to 0
    # instead of surviving as a coloured outline on a new backdrop.
    blackpoint = min(0.45, max(0.0, get_settings().removal_alpha_blackpoint))
    smooth = np.clip((smooth - blackpoint) / (1.0 - blackpoint), 0.0, 1.0)

    binary = (prob >= 0.5).astype(np.uint8)
    kernel = np.ones((band * 2 + 1, band * 2 + 1), np.uint8)
    edge = (cv2.dilate(binary, kernel) - cv2.erode(binary, kernel)) > 0
    alpha = np.where(edge, smooth, binary.astype(np.float32))
    return _component_cleanup(alpha)


def decontaminate(rgb: np.ndarray, alpha: np.ndarray) -> np.ndarray:
    """Remove background colour bleeding from semi-transparent edge pixels.

    The stored RGB is straight (not premultiplied), so at soft edges the original
    background colour remains in RGB and shows as a fringe on a new background.
    Estimate the local background from low-alpha pixels and invert the
    compositing equation only where alpha is genuinely partial.
    """
    import cv2  # type: ignore

    if alpha is None or alpha.size == 0:
        return rgb
    height, width = alpha.shape
    if height < 4 or width < 4:
        return rgb

    sigma = max(1.0, min(height, width) / 300.0)
    alpha_f = alpha[:, :, None].astype(np.float32)
    weight = np.clip(1.0 - alpha, 0.0, 1.0)[:, :, None] ** 2
    source = rgb.astype(np.float32)
    numerator = cv2.GaussianBlur(source * weight, (0, 0), sigma)
    denominator = cv2.GaussianBlur(weight, (0, 0), sigma)
    if denominator.ndim == 2:
        denominator = denominator[:, :, None]
    background = numerator / np.maximum(denominator, 1e-6)
    foreground = (source - (1.0 - alpha_f) * background) / np.maximum(alpha_f, 0.08)
    blend = np.clip(4.0 * alpha_f * (1.0 - alpha_f), 0.0, 1.0)
    cleaned = source * (1.0 - blend) + np.clip(foreground, 0.0, 255.0) * blend
    return np.clip(cleaned, 0.0, 255.0).astype(np.uint8)


def remove_background(
    image: Image.Image, alpha_matting: bool
) -> tuple[np.ndarray, np.ndarray, str, dict]:
    """Return ``(rgb, alpha8, device, info)`` for a transparent cutout."""
    prob, device, net, meta, engine = _predict(image)
    full = resize_mask(prob, image.size)
    rgb = np.asarray(image.convert("RGB"), dtype=np.uint8)
    if alpha_matting:
        full = _detail_mask(image, full, net, meta, device)
    alpha = refine_alpha(full, alpha_matting, rgb=rgb)
    rgb = decontaminate(rgb, alpha)
    alpha8 = np.clip(alpha * 255.0, 0, 255).round().astype(np.uint8)
    if engine == "birefnet-vulkan":
        info = {"engine": "birefnet-vulkan", "model": "birefnet-general"}
    else:
        info = {
            "engine": "ncnn-vulkan" if device == "vulkan" else "ncnn-cpu",
            "model": get_settings().removal_model,
        }
    return rgb, alpha8, device, info
