from __future__ import annotations

from app.main import _clean_status


class FakeJobStatus:
    def __init__(self, value: str) -> None:
        self.value = value


def test_clean_status_accepts_rq_enum_values() -> None:
    assert _clean_status(FakeJobStatus("started")) == "processing"
    assert _clean_status(FakeJobStatus("finished")) == "success"
    assert _clean_status(FakeJobStatus("failed")) == "error"
    assert _clean_status(FakeJobStatus("canceled")) == "cancelled"


def test_clean_status_accepts_string_representations() -> None:
    assert _clean_status("JobStatus.STARTED") == "processing"
    assert _clean_status("jobstarted") == "processing"
    assert _clean_status("JobStatus.FINISHED") == "success"
    assert _clean_status("queued") == "queued"


def test_clean_status_falls_back_to_queued() -> None:
    assert _clean_status(None) == "queued"
    assert _clean_status("") == "queued"
