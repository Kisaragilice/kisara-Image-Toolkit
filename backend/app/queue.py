"""Redis/RQ queue helpers shared by the API and workers."""

from __future__ import annotations

from functools import lru_cache

from redis import Redis
from rq import Queue
from rq.job import Job

from .config import get_settings


@lru_cache(maxsize=1)
def get_redis() -> Redis:
    return Redis.from_url(get_settings().redis_url, socket_timeout=5, socket_connect_timeout=5)


@lru_cache(maxsize=1)
def get_queues() -> dict[str, Queue]:
    settings = get_settings()
    connection = get_redis()
    return {
        "cpu": Queue("cpu", connection=connection, default_timeout=settings.cpu_job_timeout),
        "gpu": Queue("gpu", connection=connection, default_timeout=settings.gpu_job_timeout),
    }


def queue_for_tool(tool: str) -> str:
    return "gpu" if tool in {"ai-upscale", "background-removal"} else "cpu"


def cancel_key(job_id: str) -> str:
    return f"kisara:cancel:{job_id}"


def request_cancel(job_id: str) -> bool:
    settings = get_settings()
    connection = get_redis()
    connection.setex(cancel_key(job_id), settings.job_ttl_seconds, "1")
    try:
        job = Job.fetch(job_id, connection=connection)
        raw_status = job.get_status(refresh=True)
        status = str(getattr(raw_status, "value", raw_status)).lower().rsplit(".", 1)[-1]
        if status in {"queued", "deferred", "scheduled"}:
            job.cancel()
    except Exception:
        # A missing/expired job is still reported as cancelled by the endpoint.
        pass
    return True


def is_canceled(job_id: str) -> bool:
    try:
        return bool(get_redis().exists(cancel_key(job_id)))
    except Exception:
        return False
