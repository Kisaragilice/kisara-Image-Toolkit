"""RQ worker task that runs one Kisara job."""

from __future__ import annotations

import logging
import time
from pathlib import Path

from rq import get_current_job

from .config import get_settings
from .processors.common import JobCanceled, ProcessingError
from .processors.background import process_background_removal
from .processors.cpu import process_cpu
from .processors.upscale import process_upscale
from .queue import is_canceled
from .schemas import JobOptions
from .storage import MIME_BY_OUTPUT, cleanup_expired, safe_stem
from .processors.common import output_extension

logger = logging.getLogger(__name__)


def _report(job, progress: int, stage: str) -> None:
    if job is None:
        return
    job.meta["progress"] = max(0, min(100, int(progress)))
    job.meta["stage"] = stage
    job.save_meta()


def process_job(
    job_id: str,
    source_path: str,
    tool: str,
    options_payload: dict,
    original_name: str,
) -> dict:
    """Execute a CPU/GPU job inside an RQ worker.

    The source upload is deleted in `finally`; only the output remains until the
    retention window expires.
    """
    settings = get_settings()
    job = get_current_job()
    source = Path(source_path)
    options = JobOptions.model_validate(options_payload)
    extension = output_extension(options.format)
    output_name = f"{safe_stem(original_name)}-{tool}.{extension}"
    output_path = settings.result_dir / f"{job_id}.{extension}"
    started = time.monotonic()

    _report(job, 1, "Queued")
    try:
        if is_canceled(job_id):
            raise JobCanceled("Job cancelled before it started.")
        _report(job, 3, "Validating image")

        def progress(percent: int, stage: str) -> None:
            _report(job, percent, stage)

        if tool == "ai-upscale":
            metadata = process_upscale(
                source, output_path, options, progress, lambda: is_canceled(job_id)
            )
        elif tool == "background-removal":
            metadata = process_background_removal(
                source, output_path, options, progress, lambda: is_canceled(job_id)
            )
        else:
            metadata = process_cpu(
                tool, source, output_path, options, progress, lambda: is_canceled(job_id)
            )

        if not output_path.exists():
            raise ProcessingError("The worker finished without producing an output file.")

        metadata.update(
            {
                "output": str(output_path),
                "filename": output_name,
                "mime": MIME_BY_OUTPUT[options.format],
                "tool": tool,
                "elapsed_ms": metadata.get("elapsed_ms")
                or int((time.monotonic() - started) * 1000),
            }
        )
        if job is not None:
            job.meta["progress"] = 100
            job.meta["stage"] = "Finished"
            job.meta["result"] = metadata
            job.save_meta()
        return metadata

    except JobCanceled as exc:
        if job is not None:
            job.meta["canceled"] = True
            job.meta["error"] = "Job cancelled."
            job.meta["stage"] = "Cancelled"
            job.save_meta()
        logger.info("Job %s cancelled", job_id)
        raise exc

    except Exception as exc:
        if job is not None:
            job.meta["error"] = str(exc) or exc.__class__.__name__
            job.meta["stage"] = "Failed"
            job.save_meta()
        logger.exception("Job %s failed", job_id)
        raise

    finally:
        source.unlink(missing_ok=True)
        # Opportunistic cleanup; the API also runs a periodic cleanup loop.
        try:
            cleanup_expired(
                settings.upload_dir,
                settings.result_dir,
                settings.job_ttl_seconds,
                settings.gpu_job_timeout + 600,
            )
        except Exception:  # pragma: no cover
            logger.warning("Opportunistic cleanup failed", exc_info=True)
