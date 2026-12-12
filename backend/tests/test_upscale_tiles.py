from __future__ import annotations

import pytest

from app.config import get_settings
from app.processors.upscale import _tile_candidates


@pytest.fixture(autouse=True)
def _clear_settings_cache():
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def test_large_requested_tile_is_clamped_and_retried_smaller(monkeypatch) -> None:
    monkeypatch.setenv("REALESRGAN_MAX_TILE", "256")
    # A 512 tile can silently corrupt output on some AMD/RADV cards.
    assert _tile_candidates(512) == [256, 128, 64]


def test_small_requested_tile_only_adds_smaller_fallbacks(monkeypatch) -> None:
    monkeypatch.setenv("REALESRGAN_MAX_TILE", "256")
    assert _tile_candidates(128) == [128, 64]


def test_tiny_requested_tile_has_no_smaller_fallback(monkeypatch) -> None:
    monkeypatch.setenv("REALESRGAN_MAX_TILE", "256")
    assert _tile_candidates(64) == [64]


def test_auto_tile_starts_at_the_safe_default(monkeypatch) -> None:
    monkeypatch.setenv("REALESRGAN_MAX_TILE", "384")
    monkeypatch.setenv("REALESRGAN_TILE", "384")
    get_settings.cache_clear()
    # Auto must not let the CLI pick 512, which silently blanks on 8GB AMD.
    assert _tile_candidates(0) == [384, 256, 128, 64]


def test_max_tile_zero_disables_the_cap(monkeypatch) -> None:
    monkeypatch.setenv("REALESRGAN_MAX_TILE", "0")
    assert _tile_candidates(512) == [512, 256, 128, 64]


def test_model_scale_is_read_from_the_filename() -> None:
    from app.processors.upscale import _model_scale

    assert _model_scale("realesrgan-x2plus") == 2
    assert _model_scale("realesrgan-x4plus") == 4
    assert _model_scale("realesr-animevideov3-x3") == 3
    assert _model_scale("realesr-general-x4v3") == 4


def test_auto_model_uses_the_native_2x_checkpoint(monkeypatch) -> None:
    from app.processors.upscale import _resolve_model

    monkeypatch.setenv("REALESRGAN_MODEL", "auto")
    get_settings.cache_clear()
    installed = ["realesrgan-x2plus", "realesrgan-x4plus"]
    assert _resolve_model("auto", 2, installed) == "realesrgan-x2plus"
    assert _resolve_model("auto", 4, installed) == "realesrgan-x4plus"


def test_auto_model_falls_back_when_the_2x_checkpoint_is_missing(monkeypatch) -> None:
    from app.processors.upscale import _resolve_model

    monkeypatch.setenv("REALESRGAN_MODEL", "auto")
    get_settings.cache_clear()
    assert _resolve_model("auto", 2, ["realesrgan-x4plus"]) == "realesrgan-x4plus"


def test_sharpen_is_a_noop_at_zero() -> None:
    import numpy as np

    from app.processors.upscale import _apply_sharpen

    source = np.zeros((8, 8, 3), dtype=np.uint8)
    source[4, 4] = 255
    assert np.array_equal(_apply_sharpen(source, 0.0), source)
