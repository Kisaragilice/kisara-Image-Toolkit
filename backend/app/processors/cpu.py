"""CPU image processing with OpenCV and Pillow."""

from __future__ import annotations

import time
from pathlib import Path

import cv2
import numpy as np

from ..schemas import JobOptions
from .common import ProgressCallback, load_array, save_array


def _resize_target(
    width: int,
    height: int,
    requested_width: int | None,
    requested_height: int | None,
    keep_aspect: bool,
) -> tuple[int, int]:
    if requested_width and requested_height:
        if keep_aspect:
            scale = min(requested_width / width, requested_height / height)
            return max(1, round(width * scale)), max(1, round(height * scale))
        return requested_width, requested_height
    if requested_width:
        return requested_width, max(1, round(height * requested_width / width))
    if requested_height:
        return max(1, round(width * requested_height / height)), requested_height
    return width, height


def process_cpu(
    tool: str,
    source_path: Path,
    output_path: Path,
    options: JobOptions,
    progress: ProgressCallback,
    is_canceled,
) -> dict:
    started = time.monotonic()
    progress(8, "Decoding image")
    rgb, alpha = load_array(source_path)
    if is_canceled():
        from .common import JobCanceled

        raise JobCanceled("Job cancelled.")
    height, width = rgb.shape[:2]

    if tool == "resize":
        target_width, target_height = _resize_target(
            width, height, options.width, options.height, options.keep_aspect
        )
        progress(35, f"Resizing to {target_width}x{target_height}")
        interpolation = (
            cv2.INTER_AREA
            if target_width * target_height < width * height
            else cv2.INTER_LANCZOS4
        )
        rgb = cv2.resize(rgb, (target_width, target_height), interpolation=interpolation)
        if alpha is not None:
            alpha = cv2.resize(alpha, (target_width, target_height), interpolation=interpolation)
        height, width = rgb.shape[:2]

    elif tool == "grayscale":
        progress(40, "Converting to grayscale")
        gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
        rgb = cv2.cvtColor(gray, cv2.COLOR_GRAY2RGB)

    elif tool == "equalize":
        progress(40, "Equalizing histogram")
        lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB)
        l_channel, a_channel, b_channel = cv2.split(lab)
        clahe = cv2.createCLAHE(clipLimit=options.clip_limit, tileGridSize=(8, 8))
        l_channel = clahe.apply(l_channel)
        rgb = cv2.cvtColor(cv2.merge([l_channel, a_channel, b_channel]), cv2.COLOR_LAB2RGB)

    elif tool == "denoise":
        progress(35, "Reducing noise (this can take a while)")
        rgb = cv2.fastNlMeansDenoisingColored(
            rgb, None, options.strength, options.strength, 7, 21
        )

    elif tool == "threshold":
        progress(40, "Applying threshold")
        gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
        if options.threshold_method == "otsu":
            _, binary = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        elif options.threshold_method == "adaptive":
            offset = max(1, min(30, round(options.threshold / 8)))
            binary = cv2.adaptiveThreshold(
                gray,
                255,
                cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
                cv2.THRESH_BINARY,
                31,
                offset,
            )
        else:
            _, binary = cv2.threshold(gray, options.threshold, 255, cv2.THRESH_BINARY)
        rgb = cv2.cvtColor(binary, cv2.COLOR_GRAY2RGB)

    elif tool == "sharpen":
        progress(40, "Sharpening image")
        blurred = cv2.GaussianBlur(rgb, (0, 0), options.sharpen_radius)
        amount = options.sharpen_amount / 100.0
        rgb = cv2.addWeighted(rgb, 1.0 + amount, blurred, -amount, 0)

    elif tool in {"compress", "convert"}:
        progress(45, "Encoding image")
    else:
        raise ValueError(f"Unknown CPU tool: {tool}")

    if is_canceled():
        from .common import JobCanceled

        raise JobCanceled("Job cancelled.")

    progress(82, "Writing output")
    save_array(rgb, alpha, output_path, options.format, options.quality)
    progress(100, "Finished")
    return {
        "output": str(output_path),
        "width": int(width),
        "height": int(height),
        "format": options.format,
        "engine": "opencv-cpu",
        "elapsed_ms": int((time.monotonic() - started) * 1000),
    }
