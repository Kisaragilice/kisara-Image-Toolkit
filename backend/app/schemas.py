"""Request/response schemas for the Kisara API."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

OutputFormat = Literal["png", "jpeg", "webp", "avif"]
ThresholdMethod = Literal["otsu", "binary", "adaptive"]
UpscaleModel = str

CPU_TOOLS = {
    "compress",
    "resize",
    "convert",
    "grayscale",
    "equalize",
    "denoise",
    "threshold",
    "sharpen",
}
# Background removal now runs on the GPU worker (NCNN Vulkan) so it shares the
# GPU with Real-ESRGAN and never competes for VRAM with a CPU-queue copy.
GPU_TOOLS = {"ai-upscale", "background-removal"}
ALL_TOOLS = CPU_TOOLS | GPU_TOOLS


class JobOptions(BaseModel):
    """Validated options for every tool.

    Only a subset is used by each tool, which keeps the API surface small while
    still rejecting out-of-range values before a job reaches the worker.
    """

    model_config = ConfigDict(extra="forbid")

    format: OutputFormat = "png"
    quality: int = Field(default=82, ge=1, le=100)

    width: int | None = Field(default=None, ge=1, le=16384)
    height: int | None = Field(default=None, ge=1, le=16384)
    keep_aspect: bool = True

    clip_limit: float = Field(default=2.0, ge=0.5, le=10.0)
    strength: int = Field(default=10, ge=1, le=50)
    threshold: int = Field(default=128, ge=0, le=255)
    threshold_method: ThresholdMethod = "otsu"
    sharpen_amount: float = Field(default=100.0, ge=0.0, le=300.0)
    sharpen_radius: float = Field(default=1.5, ge=0.3, le=10.0)

    scale: Literal[2, 4] = 2
    model: UpscaleModel = Field(default="realesrgan-x4plus", max_length=80, pattern=r"^[A-Za-z0-9._-]+$")
    tile: int = Field(default=256, ge=0, le=2048)

    alpha_matting: bool = False


class JobCreated(BaseModel):
    job_id: str
    status: str
    tool: str
    queue: str
    poll_url: str


class JobState(BaseModel):
    job_id: str
    status: str
    tool: str | None = None
    progress: int = 0
    stage: str | None = None
    error: str | None = None
    created_at: str | None = None
    result: dict | None = None
    download_url: str | None = None


class HealthResponse(BaseModel):
    status: str
    version: str
    redis: bool
    queues: dict[str, int]
    upscaler: dict
    removal: dict = {}
    limits: dict
