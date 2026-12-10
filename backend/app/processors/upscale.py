"""Real-ESRGAN NCNN Vulkan upscaling engine.

This module intentionally calls the real `realesrgan-ncnn-vulkan` executable.
There is no "resize fallback pretending to be AI": the only CPU fallback is
running the same neural network through Mesa's Vulkan CPU driver (lavapipe).
"""

from __future__ import annotations

import logging
import os
import re
import select
import shutil
import subprocess
import time
from pathlib import Path

import numpy as np
from PIL import Image
from PIL import ImageOps

from ..config import get_settings
from ..schemas import JobOptions
from .common import (
    BlankOutputError,
    JobCanceled,
    ProcessingError,
    ProgressCallback,
    _image_is_blank,
    load_array,
    save_array,
)

logger = logging.getLogger(__name__)

PROGRESS_RE = re.compile(r"(\d{1,3}(?:\.\d+)?)\s*%")
VULKAN_DEVICE_RE = re.compile(
    r"GPU(?P<index>\d+):(?P<body>.*?)(?=\nGPU\d+:|\Z)", re.DOTALL
)
VULKAN_ICD_CANDIDATES = (
    "/usr/share/vulkan/icd.d/lvp_icd.x86_64.json",
    "/usr/share/vulkan/icd.d/lvp_icd.json",
    "/usr/share/vulkan/icd.d/lavapipe_icd.x86_64.json",
    "/usr/share/vulkan/icd.d/lavapipe_icd.json",
)


def available_models() -> list[str]:
    settings = get_settings()
    if not settings.upscaler_models_dir.exists():
        return []
    return sorted(
        path.stem
        for path in settings.upscaler_models_dir.glob("*.param")
        if (settings.upscaler_models_dir / f"{path.stem}.bin").exists()
    )


def _vulkan_devices() -> list[dict]:
    if not shutil.which("vulkaninfo"):
        return []
    try:
        completed = subprocess.run(
            ["vulkaninfo", "--summary"],
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return []
    output = completed.stdout + completed.stderr
    devices: list[dict] = []
    for match in VULKAN_DEVICE_RE.finditer(output):
        body = match.group("body")
        name_match = re.search(r"deviceName\s*=\s*(.+)", body)
        type_match = re.search(r"deviceType\s*=\s*(.+)", body)
        devices.append(
            {
                "index": int(match.group("index")),
                "name": name_match.group(1).strip() if name_match else "Unknown Vulkan device",
                "type": type_match.group(1).strip() if type_match else "UNKNOWN",
            }
        )
    return devices


def gpu_available() -> bool:
    for device in _vulkan_devices():
        name = device["name"].lower()
        if "llvmpipe" not in name and "lavapipe" not in name and "CPU" not in device["type"]:
            return True
    return False


def upscaler_status() -> dict:
    settings = get_settings()
    binary = settings.upscaler_binary
    models = available_models()
    devices = _vulkan_devices()
    return {
        "binary": str(binary),
        "binary_available": binary.exists() and os.access(binary, os.X_OK),
        "models_dir": str(settings.upscaler_models_dir),
        "models": models,
        "available": binary.exists() and os.access(binary, os.X_OK) and bool(models),
        "gpu_available": gpu_available(),
        "devices": devices,
        "device_mode": settings.upscaler_device,
        "max_tile": settings.upscaler_max_tile,
        "cpu_fallback": settings.upscaler_cpu_fallback,
        "max_input_pixels": settings.upscaler_max_input_pixels,
        "max_input_side": settings.upscaler_max_input_side,
    }


def _lavapipe_icd() -> str | None:
    for candidate in VULKAN_ICD_CANDIDATES:
        if Path(candidate).exists():
            return candidate
    return None


def _gpu_index() -> int | None:
    for device in _vulkan_devices():
        name = device["name"].lower()
        if "llvmpipe" not in name and "lavapipe" not in name and "CPU" not in device["type"]:
            return int(device["index"])
    return None


def _tile_candidates(requested: int) -> list[int]:
    """Return safe GPU tile sizes to try in order.

    Some AMD/RADV setups corrupt the output or fail with ``vkQueueSubmit
    failed`` at large tile sizes even when the card has enough VRAM. Clamp to
    ``REALESRGAN_MAX_TILE`` and retry smaller tiles on the GPU before giving up.
    Zero means "let Real-ESRGAN choose", so keep it as the first candidate.
    """
    settings = get_settings()
    max_tile = max(0, settings.upscaler_max_tile)
    if requested <= 0:
        candidates = [0]
    else:
        candidates = [min(requested, max_tile) if max_tile else requested]

    first = candidates[0]
    for fallback in (256, 128, 64):
        if max_tile and fallback > max_tile:
            continue
        if first > 0 and fallback >= first:
            continue
        if fallback not in candidates:
            candidates.append(fallback)
    return candidates


def _prepare_input(source_path: Path, destination: Path) -> tuple[int, int]:
    """Normalize EXIF orientation and remove metadata before inference."""
    with Image.open(source_path) as image:
        image.load()
        image = ImageOps.exif_transpose(image)
        if image.mode not in {"RGB", "RGBA"}:
            image = image.convert("RGBA" if "A" in image.getbands() else "RGB")
        image.save(destination, format="PNG")
    rgb, _ = load_array(destination)
    height, width = rgb.shape[:2]
    return width, height


def _run_binary(
    source: Path,
    output: Path,
    model: str,
    tile: int,
    gpu_index: int | None,
    force_cpu: bool,
    progress: ProgressCallback,
    is_canceled,
) -> None:
    settings = get_settings()
    if not settings.upscaler_binary.exists():
        raise ProcessingError(
            f"Real-ESRGAN binary not found at {settings.upscaler_binary}. "
            "Rebuild the backend image or mount the binary."
        )

    command = [
        str(settings.upscaler_binary),
        "-i",
        str(source),
        "-o",
        str(output),
        "-n",
        model,
        "-m",
        str(settings.upscaler_models_dir),
        "-t",
        str(max(0, tile)),
        "-j",
        settings.upscaler_threads,
        "-f",
        "png",
        "-s",
        "4",
        "-g",
        str(gpu_index if gpu_index is not None else 0),
    ]

    environment = os.environ.copy()
    if force_cpu:
        icd = _lavapipe_icd()
        if icd:
            environment["VK_ICD_FILENAMES"] = icd
        else:
            raise ProcessingError(
                "CPU fallback requested but Mesa lavapipe is not installed."
            )

    # Real-ESRGAN prints its progress to stdout/stderr with carriage returns.
    process = subprocess.Popen(
        command,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        bufsize=0,
        env=environment,
    )
    assert process.stdout is not None
    buffer = b""
    started = time.monotonic()
    try:
        while True:
            if is_canceled():
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                raise JobCanceled("Upscale cancelled.")
            ready, _, _ = select.select([process.stdout], [], [], 0.5)
            if ready:
                chunk = os.read(process.stdout.fileno(), 8192)
                if chunk:
                    buffer += chunk
                    text = buffer.decode("utf-8", "replace")
                    matches = PROGRESS_RE.findall(text)
                    if matches:
                        percent = float(matches[-1])
                        # The inference is roughly 10-90% of the total job.
                        progress(10 + int(percent * 0.78), "AI inference")
                    # Keep only the tail so the buffer cannot grow forever.
                    buffer = text[-2000:].encode("utf-8", "replace")
                    continue
            if process.poll() is not None:
                break
            if time.monotonic() - started > settings.gpu_job_timeout:
                process.kill()
                raise ProcessingError("Real-ESRGAN timed out.")
                # unreachable
        process.wait(timeout=10)
    finally:
        if process.poll() is None:
            process.kill()

    if process.returncode != 0 or not output.exists():
        tail = buffer.decode("utf-8", "replace")[-1200:]
        raise ProcessingError(
            "Real-ESRGAN failed. Check that the Vulkan driver and models are "
            f"available. Exit code {process.returncode}. {tail}"
        )


def process_upscale(
    source_path: Path,
    output_path: Path,
    options: JobOptions,
    progress: ProgressCallback,
    is_canceled,
) -> dict:
    settings = get_settings()
    started = time.monotonic()
    models = available_models()
    if not models:
        raise ProcessingError(
            "No Real-ESRGAN models were found. The Docker entrypoint seeds them "
            "into the persistent model volume on startup."
        )
    if options.model not in models:
        raise ProcessingError(
            f"Model '{options.model}' is not installed. Available: {', '.join(models)}"
        )

    progress(3, "Preparing image")
    work_dir = output_path.parent
    input_png = work_dir / f".{output_path.stem}-input.png"
    raw_output = work_dir / f".{output_path.stem}-raw4x.png"
    try:
        width, height = _prepare_input(source_path, input_png)
        if width * height > settings.upscaler_max_input_pixels or max(width, height) > settings.upscaler_max_input_side:
            raise ProcessingError(
                f"Image is too large for the AI upscaler ({width}x{height}). "
                f"Maximum is {settings.upscaler_max_input_side}px per side and "
                f"{settings.upscaler_max_input_pixels:,} pixels. Resize it first."
            )

        progress(8, "Starting Real-ESRGAN")
        mode = settings.upscaler_device
        gpu_index = _gpu_index()
        used_cpu = False
        input_blank = _image_is_blank(input_png)

        def run_checked(gpu: int | None, force_cpu: bool, tile: int) -> None:
            raw_output.unlink(missing_ok=True)
            _run_binary(
                input_png,
                raw_output,
                options.model,
                tile,
                gpu,
                force_cpu,
                progress,
                is_canceled,
            )
            if not input_blank and _image_is_blank(raw_output):
                raise BlankOutputError(
                    "Real-ESRGAN returned a blank image. The Vulkan device may "
                    "have failed; retrying with a smaller tile."
                )

        requested_tile = options.tile or settings.upscaler_tile
        candidates = _tile_candidates(requested_tile)
        cpu_tile = candidates[0] if candidates else requested_tile

        if mode == "cpu":
            used_cpu = True
            run_checked(None, True, cpu_tile)
        elif gpu_index is None:
            if not settings.upscaler_cpu_fallback:
                raise ProcessingError(
                    "UPSCALER_DEVICE=gpu was requested but no physical Vulkan GPU "
                    "was detected. Expose /dev/dri or set UPSCALER_CPU_FALLBACK=true."
                )
            progress(12, "No Vulkan GPU detected, using CPU fallback")
            used_cpu = True
            run_checked(None, True, cpu_tile)
        else:
            last_error: ProcessingError | None = None
            for attempt, tile in enumerate(candidates):
                try:
                    if attempt:
                        progress(12, f"Retrying GPU with tile {tile or 'auto'}")
                    run_checked(gpu_index, False, tile)
                    last_error = None
                    break
                except JobCanceled:
                    raise
                except ProcessingError as exc:
                    last_error = exc
                    logger.warning(
                        "GPU upscale attempt %s failed at tile %s: %s",
                        attempt + 1,
                        tile or "auto",
                        exc,
                    )
            if last_error is not None:
                if not settings.upscaler_cpu_fallback:
                    raise last_error
                progress(15, "GPU unavailable, retrying on CPU")
                used_cpu = True
                run_checked(None, True, cpu_tile)

        if is_canceled():
            raise JobCanceled("Upscale cancelled.")

        progress(92, "Scaling result")
        with Image.open(raw_output) as raw:
            raw.load()
            raw = raw.convert("RGBA" if "A" in raw.getbands() else "RGB")
            target_size = (width * options.scale, height * options.scale)
            if raw.size != target_size:
                raw = raw.resize(target_size, Image.Resampling.LANCZOS)
            array = np.array(raw)
        if array.ndim == 2:
            array = np.stack([array] * 3, axis=-1)
        if array.shape[2] == 4:
            rgb = np.ascontiguousarray(array[:, :, :3])
            alpha = np.ascontiguousarray(array[:, :, 3])
        else:
            rgb = np.ascontiguousarray(array[:, :, :3])
            alpha = None
        progress(96, "Encoding output")
        save_array(rgb, alpha, output_path, options.format, options.quality)

        if not input_blank and _image_is_blank(output_path):
            raise ProcessingError(
                "The AI upscaler produced a blank output file. Please try again "
                "or use the CPU fallback."
            )

        return {
            "output": str(output_path),
            "width": int(target_size[0]),
            "height": int(target_size[1]),
            "format": options.format,
            "engine": "realesrgan-ncnn-vulkan",
            "model": options.model,
            "device": "cpu-vulkan" if used_cpu else "gpu-vulkan",
            "elapsed_ms": int((time.monotonic() - started) * 1000),
        }
    finally:
        input_png.unlink(missing_ok=True)
        raw_output.unlink(missing_ok=True)
