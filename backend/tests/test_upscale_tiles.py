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


def test_auto_tile_keeps_auto_first(monkeypatch) -> None:
    monkeypatch.setenv("REALESRGAN_MAX_TILE", "256")
    assert _tile_candidates(0) == [0, 256, 128, 64]


def test_max_tile_zero_disables_the_cap(monkeypatch) -> None:
    monkeypatch.setenv("REALESRGAN_MAX_TILE", "0")
    assert _tile_candidates(512) == [512, 256, 128, 64]
