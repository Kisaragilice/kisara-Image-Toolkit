from __future__ import annotations

import numpy as np

from app.processors.removal_engine import (
    _guided_filter,
    _tile_starts,
    decontaminate,
    refine_alpha,
)


def test_guided_filter_keeps_a_flat_mask_flat() -> None:
    guide = np.full((32, 32), 0.5, dtype=np.float32)
    source = np.full((32, 32), 0.7, dtype=np.float32)
    result = _guided_filter(guide, source, radius=4, epsilon=1e-3)
    assert np.allclose(result, 0.7, atol=1e-4)


def test_refine_alpha_snaps_definite_background_and_foreground() -> None:
    height = width = 128
    rgb = np.zeros((height, width, 3), dtype=np.uint8)
    rgb[:, : width // 2] = (220, 40, 40)
    rgb[:, width // 2 :] = (20, 140, 220)

    prob = np.zeros((height, width), dtype=np.float32)
    prob[32:96, 32:96] = 1.0
    # A faint background bokeh patch must not survive as a translucent halo.
    prob[8:20, 8:20] = 0.08

    alpha = refine_alpha(prob, alpha_matting=True, rgb=rgb)

    assert alpha[0, 0] < 0.01
    assert alpha[64, 64] > 0.99
    assert alpha[12, 12] < 0.01
    assert 0.0 <= float(alpha.min()) and float(alpha.max()) <= 1.0


def test_refine_alpha_without_rgb_keeps_legacy_behaviour() -> None:
    prob = np.zeros((64, 64), dtype=np.float32)
    prob[:, 32:] = 1.0
    alpha = refine_alpha(prob, alpha_matting=True)
    assert alpha[0, 0] < 0.01
    assert alpha[0, 63] > 0.99


def test_decontaminate_does_not_change_opaque_or_fully_transparent_pixels() -> None:
    rgb = np.full((16, 16, 3), 90, dtype=np.uint8)
    alpha = np.zeros((16, 16), dtype=np.float32)
    alpha[4:12, 4:12] = 1.0
    result = decontaminate(rgb, alpha)
    assert np.array_equal(result, rgb)


def test_decontaminate_reduces_background_colour_spill() -> None:
    height = width = 32
    rgb = np.full((height, width, 3), 255, dtype=np.uint8)  # white background
    rgb[8:24, 8:24] = (200, 20, 20)  # red foreground
    alpha = np.zeros((height, width), dtype=np.float32)
    alpha[8:24, 8:24] = 1.0
    # Half-covered edge pixel already contains the white-backed composite.
    alpha[8, 8:24] = 0.5
    rgb[8, 8:24] = (228, 138, 138)

    result = decontaminate(rgb, alpha)

    # Green/blue spill from the white backdrop should be pulled toward the
    # foreground colour while the fully opaque interior stays untouched.
    assert result[8, 12, 1] < rgb[8, 12, 1]
    assert result[8, 12, 2] < rgb[8, 12, 2]
    assert np.array_equal(result[16, 16], rgb[16, 16])


def test_tile_starts_cover_the_full_length() -> None:
    starts = _tile_starts(2000, tile=1024, stride=640)
    assert starts[0] == 0
    assert starts[-1] + 1024 == 2000
    assert all(b > a for a, b in zip(starts, starts[1:]))
    assert _tile_starts(512, tile=1024, stride=640) == [0]
