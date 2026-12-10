"""FastAPI application exposing asynchronous image processing jobs."""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import ValidationError
from redis.exceptions import RedisError
from rq.exceptions import NoSuchJobError
from rq.job import Job

from . import __version__
from .config import get_settings
from .processors.cpu import _resize_target
from .processors.background import removal_status
from .processors.upscale import upscaler_status
from .queue import (
    cancel_key,
    get_queues,
    get_redis,
    queue_for_tool,
    request_cancel,
)
from .schemas import ALL_TOOLS, GPU_TOOLS, HealthResponse, JobCreated, JobOptions, JobState
from .storage import (
    ImageValidationError,
    cleanup_expired,
    safe_stem,
    validate_image,
)

logger = logging.getLogger(__name__)
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

settings = get_settings()
settings.ensure_directories()

STATUS_MAP = {
    "queued": "queued",
    "deferred": "queued",
    "scheduled": "queued",
    "started": "processing",
    "busy": "processing",
    "finished": "success",
    "failed": "error",
    "stopped": "error",
    "canceled": "cancelled",
    "cancelled": "cancelled",
}


def _clean_status(raw: object) -> str:
    # RQ 2 returns a JobStatus enum whose str() can be "JobStatus.STARTED" or
    # "jobstarted" depending on the code path. Normalize both forms.
    value = str(getattr(raw, "value", raw) or "").lower()
    value = value.rsplit(".", 1)[-1].removeprefix("job")
    return STATUS_MAP.get(value, value or "queued")


def _job_state(job: Job, include_result: bool = True) -> JobState:
    raw_status = job.get_status(refresh=True)
    status = _clean_status(raw_status)
    meta = job.meta or {}
    if meta.get("canceled"):
        status = "cancelled"
    progress = int(meta.get("progress") or (100 if status == "success" else 0))
    error = meta.get("error")
    if status == "error" and not error and job.exc_info:
        error = "Processing failed. Check the worker logs for details."
    result = None
    download_url = None
    if status == "success" and include_result and isinstance(job.result, dict):
        stored = job.result
        output = Path(str(stored.get("output", "")))
        if output.exists() and _inside(output, settings.result_dir):
            result = {
                key: value
                for key, value in stored.items()
                if key != "output"
            }
            result["filename"] = stored.get("filename") or output.name
            download_url = f"/api/jobs/{job.id}/result"
        else:
            status = "error"
            error = "The result file has expired. Please run the job again."
    return JobState(
        job_id=job.id,
        status=status,
        tool=meta.get("tool") or (job.kwargs or {}).get("tool"),
        progress=progress,
        stage=meta.get("stage"),
        error=error,
        created_at=job.created_at.isoformat() if job.created_at else None,
        result=result,
        download_url=download_url,
    )


def _inside(path: Path, root: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
        return True
    except ValueError:
        return False


def _fetch_job(job_id: str) -> Job:
    try:
        parsed = uuid.UUID(job_id)
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=400, detail="Invalid job id.") from exc
    try:
        return Job.fetch(str(parsed), connection=get_redis())
    except NoSuchJobError as exc:
        raise HTTPException(
            status_code=404,
            detail="Job not found or expired. Temporary results are deleted automatically.",
        ) from exc
    except RedisError as exc:
        raise HTTPException(status_code=503, detail="Job queue is unavailable.") from exc


async def _cleanup_loop() -> None:
    while True:
        try:
            await asyncio.to_thread(
                cleanup_expired,
                settings.upload_dir,
                settings.result_dir,
                settings.job_ttl_seconds,
                settings.gpu_job_timeout + 600,
            )
        except Exception:  # pragma: no cover - never kill the API loop
            logger.warning("Periodic cleanup failed", exc_info=True)
        await asyncio.sleep(max(30, settings.cleanup_interval_seconds))


@contextlib.asynccontextmanager
async def lifespan(app: FastAPI):
    settings.ensure_directories()
    task = asyncio.create_task(_cleanup_loop())
    try:
        yield
    finally:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task


app = FastAPI(
    title=settings.app_name,
    version=__version__,
    description="Asynchronous CPU/GPU image processing for the Kisara image toolkit.",
    docs_url="/api/docs",
    redoc_url=None,
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)

if settings.cors_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )


@app.get("/api/health", response_model=HealthResponse)
def health() -> HealthResponse:
    redis_ok = False
    queue_lengths = {"cpu": 0, "gpu": 0}
    try:
        get_redis().ping()
        redis_ok = True
        for name, queue in get_queues().items():
            queue_lengths[name] = len(queue)
    except RedisError:
        redis_ok = False
    status = "ok" if redis_ok else "degraded"
    return HealthResponse(
        status=status,
        version=__version__,
        redis=redis_ok,
        queues=queue_lengths,
        upscaler=upscaler_status(),
        removal=removal_status(),
        limits={
            "max_upload_bytes": settings.max_upload_bytes,
            "max_image_pixels": settings.max_image_pixels,
            "max_image_side": settings.max_image_side,
            "job_ttl_seconds": settings.job_ttl_seconds,
            "cpu_tools": sorted(ALL_TOOLS - GPU_TOOLS),
            "gpu_tools": sorted(GPU_TOOLS),
        },
    )


@app.get("/api/tools")
def tools() -> dict:
    return {
        "cpu": sorted(ALL_TOOLS - GPU_TOOLS),
        "gpu": sorted(GPU_TOOLS),
        "upscaler": upscaler_status(),
        "removal": removal_status(),
    }


@app.post("/api/jobs", response_model=JobCreated, status_code=202)
async def create_job(
    file: UploadFile = File(...),
    tool: str = Form(...),
    options: str = Form("{}"),
) -> JobCreated:
    if tool not in ALL_TOOLS:
        raise HTTPException(status_code=400, detail=f"Unknown tool '{tool}'.")

    try:
        options_payload = json.loads(options or "{}")
        if not isinstance(options_payload, dict):
            raise ValueError("options must be a JSON object")
        parsed_options = JobOptions.model_validate(options_payload)
    except (ValueError, ValidationError) as exc:
        raise HTTPException(status_code=422, detail=f"Invalid options: {exc}") from exc

    if tool == "resize" and parsed_options.width is None and parsed_options.height is None:
        raise HTTPException(status_code=422, detail="Resize requires width and/or height.")

    if tool == "ai-upscale":
        status = upscaler_status()
        if not status["available"]:
            raise HTTPException(
                status_code=503,
                detail="AI upscaler is not available. Check the model volume and worker logs.",
            )

    if tool == "background-removal":
        if parsed_options.format not in {"png", "webp"}:
            raise HTTPException(
                status_code=422,
                detail="Background removal supports transparent PNG or WebP output.",
            )
        if not removal_status()["available"]:
            raise HTTPException(
                status_code=503,
                detail="Background removal is not available. Rebuild the backend image to install the model.",
            )

    queue_name = queue_for_tool(tool)
    try:
        queue_length = len(get_queues()[queue_name])
    except RedisError as exc:
        raise HTTPException(status_code=503, detail="Job queue is unavailable.") from exc
    if queue_length >= settings.max_queue_jobs:
        raise HTTPException(
            status_code=429,
            detail="The processing queue is full. Please try again in a moment.",
        )

    job_id = str(uuid.uuid4())
    temp_path = settings.upload_dir / f".{job_id}.upload"
    total = 0
    try:
        with temp_path.open("wb") as handle:
            while chunk := await file.read(1024 * 1024):
                total += len(chunk)
                if total > settings.max_upload_bytes:
                    raise HTTPException(
                        status_code=413,
                        detail=f"File exceeds the {settings.max_upload_bytes // (1024 * 1024)} MB limit.",
                    )
                handle.write(chunk)
        if total == 0:
            raise HTTPException(status_code=400, detail="The uploaded file is empty.")

        try:
            info = validate_image(temp_path, settings.max_image_pixels, settings.max_image_side)
        except ImageValidationError as exc:
            raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

        if tool == "ai-upscale":
            if (
                info["width"] * info["height"] > settings.upscaler_max_input_pixels
                or max(info["width"], info["height"]) > settings.upscaler_max_input_side
            ):
                raise HTTPException(
                    status_code=422,
                    detail=(
                        "Image is too large for the AI upscaler. "
                        f"Maximum {settings.upscaler_max_input_side}px per side and "
                        f"{settings.upscaler_max_input_pixels:,} pixels."
                    ),
                )

        if tool == "resize":
            target_width, target_height = _resize_target(
                info["width"],
                info["height"],
                parsed_options.width,
                parsed_options.height,
                parsed_options.keep_aspect,
            )
            if (
                max(target_width, target_height) > settings.max_image_side
                or target_width * target_height > settings.max_image_pixels
            ):
                raise HTTPException(
                    status_code=422,
                    detail=(
                        "Requested resize exceeds the server limit. "
                        f"Maximum {settings.max_image_side}px per side and "
                        f"{settings.max_image_pixels:,} pixels."
                    ),
                )

        source_path = settings.upload_dir / f"{job_id}.{info['extension']}"
        temp_path.replace(source_path)
        original_name = safe_stem(file.filename)

        timeout = (
            settings.gpu_job_timeout if tool == "ai-upscale" else settings.cpu_job_timeout
        )
        try:
            queue = get_queues()[queue_name]
            queued_job = queue.enqueue(
                "app.tasks.process_job",
                job_id,
                str(source_path),
                tool,
                parsed_options.model_dump(),
                original_name,
                job_id=job_id,
                job_timeout=timeout,
                result_ttl=settings.job_ttl_seconds,
                failure_ttl=settings.job_ttl_seconds,
            )
            queued_job.meta["tool"] = tool
            queued_job.meta["progress"] = 0
            queued_job.meta["stage"] = "Queued"
            queued_job.save_meta()
        except Exception as exc:
            source_path.unlink(missing_ok=True)
            logger.exception("Could not enqueue job")
            raise HTTPException(
                status_code=503, detail="Could not queue the job. Is Redis running?"
            ) from exc

        return JobCreated(
            job_id=job_id,
            status="queued",
            tool=tool,
            queue=queue_name,
            poll_url=f"/api/jobs/{job_id}",
        )
    finally:
        temp_path.unlink(missing_ok=True)
        await file.close()


@app.get("/api/jobs/{job_id}", response_model=JobState)
def get_job(job_id: str) -> JobState:
    return _job_state(_fetch_job(job_id))


@app.get("/api/jobs/{job_id}/result")
def download_result(job_id: str) -> FileResponse:
    job = _fetch_job(job_id)
    status = _clean_status(job.get_status(refresh=True))
    if status != "success" or not isinstance(job.result, dict):
        raise HTTPException(status_code=409, detail="The job has not finished successfully.")
    output = Path(str(job.result.get("output", "")))
    if not output.exists() or not _inside(output, settings.result_dir):
        raise HTTPException(status_code=410, detail="Result expired. Run the job again.")
    filename = str(job.result.get("filename") or output.name)
    return FileResponse(
        output,
        media_type=str(job.result.get("mime") or "application/octet-stream"),
        filename=filename,
        content_disposition_type="attachment",
        headers={"Cache-Control": "no-store"},
    )


@app.delete("/api/jobs/{job_id}", response_model=JobState)
def cancel_job(job_id: str) -> JobState:
    job = _fetch_job(job_id)
    request_cancel(job.id)
    # Marking the flag is enough; the worker observes it during processing.
    state = _job_state(job)
    state.status = "cancelled" if state.status not in {"success", "error"} else state.status
    state.error = None if state.status == "cancelled" else state.error
    return state


@app.delete("/api/jobs/{job_id}/cleanup")
def delete_job_artifacts(job_id: str) -> dict:
    """Internal-friendly cleanup for a finished job (also called by tests)."""
    job = _fetch_job(job_id)
    if isinstance(job.result, dict):
        output = Path(str(job.result.get("output", "")))
        if output.exists() and _inside(output, settings.result_dir):
            output.unlink(missing_ok=True)
    return {"deleted": True}


@app.exception_handler(RedisError)
async def redis_error_handler(_request, exc: RedisError):
    logger.error("Redis error: %s", exc)
    from fastapi.responses import JSONResponse

    return JSONResponse(status_code=503, content={"detail": "Queue backend unavailable."})
