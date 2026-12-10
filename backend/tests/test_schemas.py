from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.schemas import ALL_TOOLS, CPU_TOOLS, GPU_TOOLS, JobOptions


def test_tool_sets_are_disjoint() -> None:
    assert CPU_TOOLS | GPU_TOOLS == ALL_TOOLS
    assert not CPU_TOOLS & GPU_TOOLS


def test_options_reject_unknown_fields() -> None:
    with pytest.raises(ValidationError):
        JobOptions.model_validate({"format": "png", "made_up": True})


def test_options_reject_out_of_range_values() -> None:
    with pytest.raises(ValidationError):
        JobOptions.model_validate({"quality": 0})
    with pytest.raises(ValidationError):
        JobOptions.model_validate({"sharpen_radius": 99})
    with pytest.raises(ValidationError):
        JobOptions.model_validate({"scale": 3})


def test_options_defaults_are_safe() -> None:
    options = JobOptions()
    assert options.format == "png"
    assert options.quality == 82
    assert options.threshold_method == "otsu"
    assert options.scale == 2
    assert options.alpha_matting is False
    assert "background-removal" in GPU_TOOLS
    assert "background-removal" not in CPU_TOOLS
