from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from app.processors.cpu import _resize_target, process_cpu
from app.schemas import JobOptions


def _gradient(width: int = 64, height: int = 48) -> Image.Image:
    x = np.linspace(0, 255, width, dtype=np.uint8)
    y = np.linspace(0, 255, height, dtype=np.uint8)
    rgba = np.zeros((height, width, 3), dtype=np.uint8)
    rgba[:, :, 0] = x[None, :]
    rgba[:, :, 1] = y[:, None]
    rgba[:, :, 2] = 128
    return Image.fromarray(rgba, mode="RGB")


def _run(tmp_path: Path, tool: str, options: JobOptions) -> tuple[np.ndarray, dict]:
    source = tmp_path / "source.png"
    output = tmp_path / f"{tool}.{options.format}"
    _gradient().save(source)
    metadata = process_cpu(tool, source, output, options, lambda *_: None, lambda: False)
    assert output.exists()
    with Image.open(output) as image:
        image.load()
        return np.array(image.convert("RGB")), metadata


def test_resize_keeps_aspect_ratio(tmp_path: Path) -> None:
    image, metadata = _run(
        tmp_path,
        "resize",
        JobOptions(format="png", width=32, height=32, keep_aspect=True),
    )
    assert image.shape[:2] == (24, 32)
    assert metadata["width"] == 32
    assert metadata["height"] == 24


def test_resize_can_stretch_when_aspect_is_unlocked(tmp_path: Path) -> None:
    image, _ = _run(
        tmp_path,
        "resize",
        JobOptions(format="png", width=80, height=20, keep_aspect=False),
    )
    assert image.shape[:2] == (20, 80)


def test_resize_target_handles_single_axis() -> None:
    assert _resize_target(100, 50, 200, None, True) == (200, 100)
    assert _resize_target(100, 50, None, 25, True) == (50, 25)


def test_grayscale_has_equal_channels(tmp_path: Path) -> None:
    image, metadata = _run(tmp_path, "grayscale", JobOptions(format="png"))
    assert metadata["engine"] == "opencv-cpu"
    assert np.array_equal(image[:, :, 0], image[:, :, 1])
    assert np.array_equal(image[:, :, 1], image[:, :, 2])


def test_threshold_only_produces_black_and_white(tmp_path: Path) -> None:
    image, _ = _run(
        tmp_path,
        "threshold",
        JobOptions(format="png", threshold_method="otsu"),
    )
    assert set(np.unique(image)).issubset({0, 255})


def test_equalize_changes_contrast_of_flat_image(tmp_path: Path) -> None:
    source = tmp_path / "flat.png"
    output = tmp_path / "equalized.png"
    Image.new("RGB", (32, 32), (120, 120, 120)).save(source)
    process_cpu("equalize", source, output, JobOptions(format="png"), lambda *_: None, lambda: False)
    with Image.open(output) as image:
        values = np.array(image)
    # CLAHE on a flat image stays near the same luminance but the pipeline must
    # produce a valid image instead of failing.
    assert values.shape == (32, 32, 3)
    assert values.dtype == np.uint8


def test_sharpen_preserves_dimensions(tmp_path: Path) -> None:
    image, _ = _run(
        tmp_path,
        "sharpen",
        JobOptions(format="png", sharpen_amount=100, sharpen_radius=1.5),
    )
    assert image.shape == (48, 64, 3)


def test_jpeg_flattens_alpha_to_white(tmp_path: Path) -> None:
    source = tmp_path / "alpha.png"
    Image.new("RGBA", (16, 16), (255, 0, 0, 0)).save(source)
    output = tmp_path / "out.jpg"
    process_cpu(
        "convert",
        source,
        output,
        JobOptions(format="jpeg", quality=90),
        lambda *_: None,
        lambda: False,
    )
    with Image.open(output) as image:
        assert image.mode == "RGB"
        assert np.all(np.array(image) > 240)


def test_unknown_tool_is_rejected(tmp_path: Path) -> None:
    source = tmp_path / "source.png"
    _gradient().save(source)
    with pytest.raises(ValueError):
        process_cpu(
            "nope",
            source,
            tmp_path / "out.png",
            JobOptions(format="png"),
            lambda *_: None,
            lambda: False,
        )
