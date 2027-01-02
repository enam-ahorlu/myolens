"""The uploaded session recording (schema ``sessions/{sid}``, SRS §4.2 D).

A session is created in two stages, mirroring the calibration upload path (ADR-002): the
browser puts the raw recording directly in the bucket, then ``POST /v1/sessions`` registers the
object against a participant and validates it (D1-D3). ``POST /v1/sessions/{sid}/segment``
(``routers.sessions``) runs the actual pipeline and moves status from ``uploaded`` to
``segmented``. ``POST /v1/sessions/{sid}/approve`` (E7's explicit gate) moves it to ``approved``,
after which bout corrections are refused (``errors.SegmentationLocked``).
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import UTC, datetime
from enum import StrEnum
from typing import Any
from uuid import uuid4

from app.domain.import_format import ImportFormat
from app.domain.signal_quality import SignalWarning


class SessionStatus(StrEnum):
    UPLOADED = "uploaded"
    SEGMENTED = "segmented"
    APPROVED = "approved"


@dataclass(frozen=True)
class Session:
    id: str
    participant_id: str
    created_by: str
    created_at: datetime
    source_object: str
    sample_count: int
    duration_seconds: float
    status: SessionStatus
    #: Recorded once segmentation runs (D4's provenance requirement, and G1's export field).
    model_version: str | None = None
    model_hash: str | None = None
    #: ``None`` on a segmented session means each muscle is measured against its own peak in the
    #: recording, because the participant had no calibration (ADR-015).
    calibration_version: int | None = None
    #: Only without a calibration: "familiar", "unfamiliar" or "not_checked" (``own_peak``).
    signal_check: str | None = None
    window_count: int | None = None
    #: The movements the output was limited to, and the statistics used to standardise.
    performed_tasks: tuple[str, ...] | None = None
    normalisation: str | None = None
    #: Faults found in the raw signal at upload. ``None`` on sessions made before the checks.
    signal_warnings: tuple[SignalWarning, ...] | None = None
    #: The reviewer stated at approval that every bout was checked, so it may be learned from.
    all_checked: bool = False
    #: The checked recordings whose model voted on this session (ADR-010). Empty if none did.
    learned_from: tuple[str, ...] = ()
    #: How the uploaded file is laid out, when it is not in MyoLens's own format (ADR-013).
    import_format: ImportFormat | None = None
    #: What the clinician calls this recording. Held to the participant code's alphabet, and only
    #: ever sent when they say the name identifies nobody.
    code: str | None = None

    def to_document(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "participantId": self.participant_id,
            "createdBy": self.created_by,
            "createdAt": self.created_at.isoformat(),
            "sourceObject": self.source_object,
            "sampleCount": self.sample_count,
            "durationSeconds": self.duration_seconds,
            "status": self.status.value,
            "modelVersion": self.model_version,
            "modelHash": self.model_hash,
            "calibrationVersion": self.calibration_version,
            "signalCheck": self.signal_check,
            "windowCount": self.window_count,
            "performedTasks": None if self.performed_tasks is None else list(self.performed_tasks),
            "normalisation": self.normalisation,
            "signalWarnings": None
            if self.signal_warnings is None
            else [w.to_document() for w in self.signal_warnings],
            "allChecked": self.all_checked,
            "learnedFrom": list(self.learned_from),
            "importFormat": None if self.import_format is None else self.import_format.model_dump(),
            "code": self.code,
        }

    @staticmethod
    def from_document(doc: dict[str, Any]) -> Session:
        return Session(
            id=doc["id"],
            participant_id=doc["participantId"],
            created_by=doc["createdBy"],
            created_at=datetime.fromisoformat(doc["createdAt"]),
            source_object=doc["sourceObject"],
            sample_count=doc["sampleCount"],
            duration_seconds=doc["durationSeconds"],
            status=SessionStatus(doc["status"]),
            model_version=doc.get("modelVersion"),
            model_hash=doc.get("modelHash"),
            calibration_version=doc.get("calibrationVersion"),
            signal_check=doc.get("signalCheck"),
            window_count=doc.get("windowCount"),
            performed_tasks=tuple(doc["performedTasks"]) if doc.get("performedTasks") else None,
            normalisation=doc.get("normalisation"),
            signal_warnings=None
            if doc.get("signalWarnings") is None
            else tuple(SignalWarning.from_document(w) for w in doc["signalWarnings"]),
            all_checked=doc.get("allChecked", False),
            learned_from=tuple(doc.get("learnedFrom", ())),
            import_format=ImportFormat.from_document(doc.get("importFormat")),
            code=doc.get("code"),
        )


def new_session(
    *,
    participant_id: str,
    created_by: str,
    source_object: str,
    sample_count: int,
    duration_seconds: float,
    signal_warnings: tuple[SignalWarning, ...] | None = None,
    import_format: ImportFormat | None = None,
    code: str | None = None,
) -> Session:
    return Session(
        id=str(uuid4()),
        participant_id=participant_id,
        created_by=created_by,
        created_at=datetime.now(UTC),
        source_object=source_object,
        sample_count=sample_count,
        duration_seconds=duration_seconds,
        status=SessionStatus.UPLOADED,
        signal_warnings=signal_warnings,
        import_format=import_format,
        code=code,
    )


def mark_segmented(
    session: Session,
    *,
    model_version: str,
    model_hash: str,
    calibration_version: int | None,
    signal_check: str | None,
    window_count: int,
    performed_tasks: tuple[str, ...],
    normalisation: str,
    learned_from: tuple[str, ...],
) -> Session:
    return replace(
        session,
        status=SessionStatus.SEGMENTED,
        model_version=model_version,
        model_hash=model_hash,
        calibration_version=calibration_version,
        signal_check=signal_check,
        window_count=window_count,
        performed_tasks=performed_tasks,
        normalisation=normalisation,
        learned_from=learned_from,
    )


def mark_approved(session: Session, *, all_checked: bool) -> Session:
    """E7's explicit gate. Who approved it and when is on the audit entry ``routers/sessions.py``
    writes alongside this, not duplicated onto the session document itself."""
    return replace(session, status=SessionStatus.APPROVED, all_checked=all_checked)
