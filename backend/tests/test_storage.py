from __future__ import annotations

import os
import time
from pathlib import Path

import pytest
from PIL import Image

from app.storage import (
    ImageValidationError,
    cleanup_expired,
    safe_stem,
    validate_image,
)


def test_validate_image_uses_decoded_format(tmp_path: Path) -> None:
    path = tmp_path / "actually-a-png.jpg"
    Image.new("RGB", (40, 20), (10, 20, 30)).save(path, format="PNG")
    info = validate_image(path, max_pixels=10_000, max_side=1000)
    assert info["format"] == "PNG"
    assert info["extension"] == "png"
    assert info["mime"] == "image/png"
    assert (info["width"], info["height"]) == (40, 20)


def test_validate_image_rejects_non_image(tmp_path: Path) -> None:
    path = tmp_path / "not-an-image.png"
    path.write_text("hello", encoding="utf-8")
    with pytest.raises(ImageValidationError):
        validate_image(path, max_pixels=10_000, max_side=1000)


def test_validate_image_rejects_excessive_pixels(tmp_path: Path) -> None:
    path = tmp_path / "large.png"
    Image.new("RGB", (200, 200)).save(path)
    with pytest.raises(ImageValidationError, match="too large"):
        validate_image(path, max_pixels=10_000, max_side=1000)


def test_validate_image_rejects_long_side(tmp_path: Path) -> None:
    path = tmp_path / "wide.png"
    Image.new("RGB", (300, 10)).save(path)
    with pytest.raises(ImageValidationError, match="side is too large"):
        validate_image(path, max_pixels=1_000_000, max_side=100)


def test_safe_stem_removes_path_and_unsafe_characters() -> None:
    assert safe_stem("../../my photo (1).png") == "my-photo-1"
    assert safe_stem("") == "image"
    assert safe_stem(None) == "image"


def test_cleanup_expired_keeps_recent_uploads_and_removes_old_results(tmp_path: Path) -> None:
    uploads = tmp_path / "uploads"
    results = tmp_path / "results"
    uploads.mkdir()
    results.mkdir()

    old_upload = uploads / "old.upload"
    old_upload.write_bytes(b"x")
    old_result = results / "old.png"
    old_result.write_bytes(b"x")
    old_time = time.time() - 10_000
    os.utime(old_upload, (old_time, old_time))
    os.utime(old_result, (old_time, old_time))

    removed = cleanup_expired(uploads, results, ttl_seconds=60, upload_grace_seconds=20_000)

    assert removed == 1
    assert old_upload.exists()
    assert not old_result.exists()
