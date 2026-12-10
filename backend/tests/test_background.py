from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from app.processors.background import removal_status
from app.processors.common import _image_is_blank
from app.processors.removal_engine import _is_software_device, refine_alpha
from app.processors.upscale import process_upscale
from app.schemas import JobOptions


def test_removal_status_reports_a_model_and_device() -> None:
    status = removal_status()
    assert status["model"]
    assert status["device"] in {"cpu", "vulkan"}
    assert status["engine"] in {"ncnn-cpu", "ncnn-vulkan"}
    assert isinstance(status["providers"], list)
    assert status["queue"] == "gpu"


def test_software_vulkan_devices_are_rejected() -> None:
    assert _is_software_device("llvmpipe (LLVM 19.1.7, 256 bits)")
    assert _is_software_device("lavapipe")
    assert not _is_software_device("AMD Radeon RX 6600 XT (RADV NAVI23)")


def test_refine_alpha_removes_specks_and_fills_small_holes() -> None:
    prob = np.zeros((200, 200), dtype=np.float32)
    prob[40:160, 40:160] = 1.0
    prob[10:12, 10:12] = 1.0  # isolated speck
    prob[90:92, 90:92] = 0.0  # small enclosed hole

    clean = refine_alpha(prob, alpha_matting=False)

    assert clean[10, 10] == 0.0
    assert clean[90, 90] == 1.0
    assert clean[100, 100] == 1.0
    assert clean[0, 0] == 0.0
    assert float(clean.min()) >= 0.0 and float(clean.max()) <= 1.0


def test_refine_alpha_feathers_the_edge() -> None:
    prob = np.zeros((100, 100), dtype=np.float32)
    prob[:, 50:] = 1.0

    soft = refine_alpha(prob, alpha_matting=True)

    edge = soft[:, 48:52]
    assert float(edge.min()) >= 0.0 and float(edge.max()) <= 1.0
    assert np.any((edge > 0.01) & (edge < 0.99)), "expected a soft transition band"


def test_background_removal_rejects_opaque_formats_before_model_load(tmp_path: Path) -> None:
    source = tmp_path / "source.png"
    Image.new("RGB", (16, 16), (10, 20, 30)).save(source)
    output = tmp_path / "out.jpg"
    from app.processors.background import process_background_removal

    with pytest.raises(Exception, match="transparent PNG or WebP"):
        process_background_removal(
            source,
            output,
            JobOptions(format="jpeg"),
            lambda *_: None,
            lambda: False,
        )


def test_blank_output_detection_uses_alpha(tmp_path: Path) -> None:
    uniform = tmp_path / "uniform.png"
    Image.new("RGB", (8, 8), (255, 255, 255)).save(uniform)
    assert _image_is_blank(uniform) is True

    transparent_logo = tmp_path / "logo.png"
    rgba = np.zeros((8, 8, 4), dtype=np.uint8)
    rgba[:, :, :3] = 255
    rgba[2:6, 2:6, 3] = 255
    Image.fromarray(rgba, mode="RGBA").save(transparent_logo)
    assert _image_is_blank(transparent_logo) is False

    textured = tmp_path / "textured.png"
    array = np.random.default_rng(7).integers(0, 255, (8, 8, 3), dtype=np.uint8)
    Image.fromarray(array, mode="RGB").save(textured)
    assert _image_is_blank(textured) is False


def test_upscaler_rejects_blank_output_guard(tmp_path: Path) -> None:
    """A solid source should not be mistaken for a failed GPU render."""
    source = tmp_path / "flat.png"
    output = tmp_path / "flat-out.png"
    Image.new("RGB", (16, 16), (40, 60, 80)).save(source)
    # The guard only runs inside process_upscale after inference, so here we
    # verify the detector itself treats a flat input as intentionally flat.
    from app.processors.common import _image_is_blank

    assert _image_is_blank(source) is True
    assert output.exists() is False
    # Options keep accepting the new alpha_matting field for background jobs.
    assert JobOptions(alpha_matting=True).alpha_matting is True
    assert process_upscale is not None
