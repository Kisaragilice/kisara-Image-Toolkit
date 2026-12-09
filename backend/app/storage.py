"""Temporary file storage and upload validation."""

from __future__ import annotations

import logging
import re
import time
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

try:  # Optional AVIF codec for Pillow. The Docker image also installs avifdec.
    import pillow_avif  # type: ignore  # noqa: F401
except Exception:  # pragma: no cover - optional dependency
    pillow_avif = None

logger = logging.getLogger(__name__)

ALLOWED_FORMATS = {"PNG", "JPEG", "WEBP", "AVIF"}
FORMAT_EXTENSION = {"PNG": "png", "JPEG": "jpg", "WEBP": "webp", "AVIF": "avif"}
EXTENSION_FORMAT = {"png": "PNG", "jpg": "JPEG", "jpeg": "JPEG", "webp": "WEBP", "avif": "AVIF"}
MIME_BY_FORMAT = {
    "PNG": "image/png",
    "JPEG": "image/jpeg",
    "WEBP": "image/webp",
    "AVIF": "image/avif",
}
MIME_BY_OUTPUT = {
    "png": "image/png",
    "jpeg": "image/jpeg",
    "webp": "image/webp",
    "avif": "image/avif",
}


class ImageValidationError(ValueError):
    """Raised when an uploaded file is not a safe, supported image."""

    def __init__(self, message: str, status_code: int = 422) -> None:
        super().__init__(message)
        self.status_code = status_code


def safe_stem(filename: str | None) -> str:
    """Return a filesystem/header safe filename stem."""
    name = Path(filename or "image").name
    stem = Path(name).stem or "image"
    stem = re.sub(r"[^A-Za-z0-9._-]+", "-", stem).strip("-._")
    return (stem or "image")[:80]


def validate_image(path: Path, max_pixels: int, max_side: int) -> dict:
    """Validate a file using its actual decoded format, not the client MIME."""
    try:
        with Image.open(path) as image:
            image_format = (image.format or "").upper()
            width, height = image.size
            # Do not trust the extension: Pillow has parsed the header by now.
            image.verify()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise ImageValidationError(
            "File is not a valid image. Supported formats: PNG, JPEG, WebP, AVIF."
        ) from exc

    if image_format not in ALLOWED_FORMATS:
        raise ImageValidationError(
            f"Format {image_format or 'unknown'} is not supported on the server. "
            "Use PNG, JPEG, WebP, or AVIF."
        )
    if width < 1 or height < 1:
        raise ImageValidationError("Image has invalid dimensions.")
    if width * height > max_pixels:
        raise ImageValidationError(
            f"Image is too large ({width}x{height}). The server limit is "
            f"{max_pixels:,} pixels."
        )
    if max(width, height) > max_side:
        raise ImageValidationError(
            f"Image side is too large ({width}x{height}). The server limit is "
            f"{max_side}px on the longest side."
        )
    return {
        "format": image_format,
        "width": width,
        "height": height,
        "extension": FORMAT_EXTENSION[image_format],
        "mime": MIME_BY_FORMAT[image_format],
    }


def open_image_rgb(path: Path) -> Image.Image:
    """Open an image, apply EXIF orientation, and return a usable preview."""
    with Image.open(path) as image:
        image.load()
        image = ImageOps.exif_transpose(image)
        if image.mode in {"RGBA", "LA"} or (image.mode == "P" and "transparency" in image.info):
            return image.convert("RGBA")
        return image.convert("RGB")


def cleanup_expired(
    upload_dir: Path,
    result_dir: Path,
    ttl_seconds: int,
    upload_grace_seconds: int | None = None,
) -> int:
    """Delete temporary files older than their retention window.

    Result files use the normal job TTL. Source uploads get a longer grace
    period so a long-running GPU job cannot have its input deleted while the
    worker is still reading it.
    """
    now = time.time()
    result_cutoff = now - max(60, ttl_seconds)
    upload_cutoff = now - max(60, ttl_seconds, upload_grace_seconds or 0)
    removed = 0
    for directory, cutoff in ((upload_dir, upload_cutoff), (result_dir, result_cutoff)):
        if not directory.exists():
            continue
        for entry in directory.iterdir():
            try:
                if entry.is_file() and entry.stat().st_mtime < cutoff:
                    entry.unlink(missing_ok=True)
                    removed += 1
            except OSError as exc:  # pragma: no cover - best effort cleanup
                logger.warning("Could not remove temporary file %s: %s", entry, exc)
    return removed
