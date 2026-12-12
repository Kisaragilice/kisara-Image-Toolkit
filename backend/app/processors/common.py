"""Shared image encoding/decoding helpers for CPU and GPU processors."""

from __future__ import annotations

import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Callable

import numpy as np
from PIL import Image, ImageOps

from ..storage import MIME_BY_OUTPUT, open_image_rgb

try:  # Optional AVIF support via pillow-avif-plugin.
    import pillow_avif  # type: ignore  # noqa: F401
except Exception:  # pragma: no cover
    pillow_avif = None


class ProcessingError(RuntimeError):
    pass


class BlankOutputError(ProcessingError):
    """The AI engine returned an empty/near-uniform image."""


def _image_is_blank(path: Path) -> bool:
    """Detect a near-uniform output (all white/black) from a failed GPU run."""
    try:
        with Image.open(path) as image:
            image.load()
            array = np.asarray(image.convert("RGBA"), dtype=np.float32)
    except Exception:
        return True
    if array.size == 0:
        return True
    # A real photo/illustration has visible variance. A driver failure or an
    # out-of-VRAM tile often produces an almost perfectly uniform image.
    # Alpha is included so transparent logos are not mistaken for blank output.
    # Use the spatial variance of luminance, not variance across colour
    # channels, so a solid coloured image still counts as flat.
    luminance = array[:, :, :3].mean(axis=2)
    rgb_std = float(luminance.std())
    alpha_std = float(array[:, :, 3].std())
    return max(rgb_std, alpha_std) < 0.75



class JobCanceled(ProcessingError):
    pass


ProgressCallback = Callable[[int, str], None]
CancelCallback = Callable[[], bool]


def load_array(path: Path) -> tuple[np.ndarray, np.ndarray | None]:
    """Return an RGB uint8 array and an optional alpha channel."""
    image = open_image_rgb(path)
    array = np.array(image)
    if array.ndim == 2:
        array = np.stack([array] * 3, axis=-1)
    if array.shape[2] == 4:
        return np.ascontiguousarray(array[:, :, :3]), np.ascontiguousarray(array[:, :, 3])
    return np.ascontiguousarray(array[:, :, :3]), None


def merge_alpha(rgb: np.ndarray, alpha: np.ndarray | None) -> np.ndarray:
    if alpha is None:
        return rgb
    if alpha.ndim == 2:
        alpha = alpha[:, :, None]
    return np.concatenate([rgb, alpha], axis=2)


def _save_with_avifenc(image: Image.Image, path: Path, quality: int) -> None:
    if not shutil.which("avifenc"):
        raise ProcessingError(
            "AVIF export is not available in this image. Install libavif or use WebP/PNG."
        )
    with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as temporary:
        temporary_path = Path(temporary.name)
    try:
        image.save(temporary_path, format="PNG")
        completed = subprocess.run(
            [
                "avifenc",
                "--min",
                "0",
                "--max",
                "63",
                "--speed",
                "6",
                "-q",
                str(max(1, min(100, quality))),
                str(temporary_path),
                str(path),
            ],
            capture_output=True,
            timeout=180,
            check=False,
        )
        if completed.returncode != 0 or not path.exists():
            raise ProcessingError(
                "AVIF encoding failed: " + completed.stderr.decode("utf-8", "replace")[-400:]
            )
    finally:
        temporary_path.unlink(missing_ok=True)


def save_array(
    rgb: np.ndarray,
    alpha: np.ndarray | None,
    path: Path,
    output_format: str,
    quality: int,
) -> None:
    """Encode an RGB array to PNG/JPEG/WebP/AVIF while stripping metadata."""
    if output_format not in MIME_BY_OUTPUT:
        raise ProcessingError(f"Unsupported output format: {output_format}")

    if output_format == "jpeg":
        # JPEG has no alpha. Composite transparent pixels onto white.
        if alpha is not None:
            alpha_3 = (alpha.astype(np.float32) / 255.0)[:, :, None]
            rgb = (rgb.astype(np.float32) * alpha_3 + 255.0 * (1.0 - alpha_3)).astype(np.uint8)
        image = Image.fromarray(rgb, mode="RGB")
        image.save(path, format="JPEG", quality=quality, optimize=True, progressive=True)
        return

    if alpha is not None:
        image = Image.fromarray(merge_alpha(rgb, alpha), mode="RGBA")
    else:
        image = Image.fromarray(rgb, mode="RGB")

    if output_format == "png":
        # ``optimize=True`` makes Pillow try every PNG filter and max zlib
        # compression. On a 12MP photo that costs ~37s and saves only ~6% of
        # the file size, which is a bad trade for an interactive toolkit.
        # Keep it for small images, stream large ones at the normal level.
        large = rgb.shape[0] * rgb.shape[1] > 2_000_000
        if large:
            image.save(path, format="PNG", compress_level=6)
        else:
            image.save(path, format="PNG", optimize=True)
    elif output_format == "webp":
        image.save(path, format="WEBP", quality=quality, method=6)
    elif output_format == "avif":
        try:
            image.save(path, format="AVIF", quality=quality)
        except Exception:
            _save_with_avifenc(image, path, quality)


def encode_preview_png(path: Path) -> Image.Image:
    return ImageOps.exif_transpose(Image.open(path)).convert("RGBA")


def output_extension(output_format: str) -> str:
    return {"jpeg": "jpg"}.get(output_format, output_format)
