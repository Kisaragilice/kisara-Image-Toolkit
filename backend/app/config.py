"""Environment-driven configuration for the Kisara backend.

All values have safe defaults so the API can start without a .env file in
development. Docker Compose passes the values from .env.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path


def _env_bool(name: str, default: bool) -> bool:
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, str(default)))
    except (TypeError, ValueError):
        return default


def _env_float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, str(default)))
    except (TypeError, ValueError):
        return default


@dataclass(frozen=True)
class Settings:
    app_name: str = "Kisara Image Toolkit API"
    version: str = "1.0.0"
    redis_url: str = "redis://127.0.0.1:6379/0"
    data_dir: Path = Path("/data")
    max_upload_bytes: int = 25 * 1024 * 1024
    max_image_pixels: int = 50_000_000
    max_image_side: int = 12_000
    max_queue_jobs: int = 40
    job_ttl_seconds: int = 1800
    cleanup_interval_seconds: int = 60
    cpu_job_timeout: int = 600
    gpu_job_timeout: int = 3600
    cors_origins: tuple[str, ...] = field(default_factory=tuple)

    upscaler_binary: Path = Path("/opt/upscayl/upscayl-bin")
    upscaler_models_dir: Path = Path("/models")
    upscaler_model: str = "auto"
    upscaler_tile: int = 384
    upscaler_max_tile: int = 384
    upscaler_threads: str = "2:4:2"
    upscaler_device: str = "auto"
    upscaler_cpu_fallback: bool = True
    upscaler_max_input_pixels: int = 16_000_000
    upscaler_max_input_side: int = 4096
    upscaler_max_output_pixels: int = 64_000_000
    upscaler_sharpen: float = 0.3
    removal_model: str = "isnet-general-use"
    removal_device: str = "auto"
    removal_threads: int = 4
    removal_max_input_side: int = 8192
    removal_detail_pass: bool = True
    removal_dark_threshold: float = 0.40
    removal_alpha_blackpoint: float = 0.25
    removal_tile: int = 1024
    removal_tile_band: int = 128
    removal_tile_stride: int = 640
    removal_max_tiles: int = 48
    removal_birefnet: bool = True
    removal_vision_cli: str = "/opt/visioncpp/bin/vision-cli"
    removal_birefnet_gguf: str = "/opt/removal/models/BiRefNet-F16.gguf"
    removal_birefnet_timeout: int = 180

    @property
    def upload_dir(self) -> Path:
        return self.data_dir / "uploads"

    @property
    def result_dir(self) -> Path:
        return self.data_dir / "results"

    def ensure_directories(self) -> None:
        self.upload_dir.mkdir(parents=True, exist_ok=True)
        self.result_dir.mkdir(parents=True, exist_ok=True)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    origins = tuple(
        origin.strip()
        for origin in os.getenv("CORS_ORIGINS", "").split(",")
        if origin.strip()
    )
    return Settings(
        app_name=os.getenv("APP_NAME", "Kisara Image Toolkit API"),
        version=os.getenv("APP_VERSION", "1.0.0"),
        redis_url=os.getenv("REDIS_URL", "redis://127.0.0.1:6379/0"),
        data_dir=Path(os.getenv("DATA_DIR", "/data")),
        max_upload_bytes=_env_int("MAX_UPLOAD_MB", 25) * 1024 * 1024,
        max_image_pixels=_env_int("MAX_IMAGE_PIXELS", 50_000_000),
        max_image_side=_env_int("MAX_IMAGE_SIDE", 12_000),
        max_queue_jobs=_env_int("MAX_QUEUE_JOBS", 40),
        job_ttl_seconds=_env_int("JOB_TTL_SECONDS", 1800),
        cleanup_interval_seconds=_env_int("CLEANUP_INTERVAL_SECONDS", 60),
        cpu_job_timeout=_env_int("CPU_JOB_TIMEOUT_SECONDS", 600),
        gpu_job_timeout=_env_int("GPU_JOB_TIMEOUT_SECONDS", 3600),
        cors_origins=origins,
        upscaler_binary=Path(
            os.getenv("REALESRGAN_BINARY", "/opt/upscayl/upscayl-bin")
        ),
        upscaler_models_dir=Path(os.getenv("REALESRGAN_MODELS_DIR", "/models")),
        upscaler_model=os.getenv("REALESRGAN_MODEL", "auto"),
        upscaler_tile=_env_int("REALESRGAN_TILE", 384),
        upscaler_max_tile=_env_int("REALESRGAN_MAX_TILE", 384),
        upscaler_threads=os.getenv("REALESRGAN_THREADS", "2:4:2"),
        upscaler_device=os.getenv("UPSCALER_DEVICE", "auto").strip().lower(),
        upscaler_cpu_fallback=_env_bool("UPSCALER_CPU_FALLBACK", True),
        upscaler_max_input_pixels=_env_int("UPSCALER_MAX_INPUT_PIXELS", 16_000_000),
        upscaler_max_input_side=_env_int("UPSCALER_MAX_INPUT_SIDE", 4096),
        upscaler_max_output_pixels=_env_int(
            "UPSCALER_MAX_OUTPUT_PIXELS", 64_000_000
        ),
        upscaler_sharpen=_env_float("UPSCALER_SHARPEN", 0.3),
        removal_model=os.getenv("REMOVAL_MODEL", "isnet-general-use"),
        removal_device=os.getenv("REMOVAL_DEVICE", "auto").strip().lower(),
        removal_threads=_env_int("REMOVAL_THREADS", 4),
        removal_max_input_side=_env_int("REMOVAL_MAX_INPUT_SIDE", 8192),
        removal_detail_pass=_env_bool("REMOVAL_DETAIL_PASS", True),
        removal_dark_threshold=_env_float("REMOVAL_DARK_THRESHOLD", 0.40),
        removal_alpha_blackpoint=_env_float("REMOVAL_ALPHA_BLACKPOINT", 0.25),
        removal_tile=_env_int("REMOVAL_TILE", 1024),
        removal_tile_band=_env_int("REMOVAL_TILE_BAND", 128),
        removal_tile_stride=_env_int("REMOVAL_TILE_STRIDE", 640),
        removal_max_tiles=_env_int("REMOVAL_MAX_TILES", 48),
        removal_birefnet=_env_bool("REMOVAL_BIREFNET", True),
        removal_vision_cli=os.getenv(
            "REMOVAL_VISION_CLI", "/opt/visioncpp/bin/vision-cli"
        ),
        removal_birefnet_gguf=os.getenv(
            "REMOVAL_BIREFNET_GGUF", "/opt/removal/models/BiRefNet-F16.gguf"
        ),
        removal_birefnet_timeout=_env_int("REMOVAL_BIREFNET_TIMEOUT", 180),
    )
