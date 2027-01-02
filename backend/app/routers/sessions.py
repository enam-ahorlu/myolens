"""Session upload and automatic segmentation (D1-D8, SRS §4.2 D).

``POST /v1/sessions`` registers an uploaded recording (D1-D3): montage validation and the
ten-minute duration cap both happen here, server-side, once the object has actually landed in
the bucket -- never trusted from the client. ``POST /v1/sessions/{sid}/segment`` runs the
pipeline D4-D8 describe: window -> Freq-72 / envelope -> whole-session z-score -> ensemble ->
restrict to the participant's calibrated output space -> smooth -> build bouts -> flag.

No metric is computed here. F1's gate (SegmentationNotApproved) belongs to the review/approval
step, not this one -- segmenting a recording is not the same act as trusting its numbers.
"""

from __future__ import annotations

import math
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Literal
from uuid import uuid4

import numpy as np
from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, Field

from app.adapters.firestore_repo import (
    COLLECTIONS,
    DocumentStore,
    Write,
    get_document_store,
)
from app.adapters.storage import ObjectStore, get_object_store
from app.auth import CurrentUser, get_current_user
from app.config import Normalisation, get_settings
from app.domain import audit
from app.domain.bouts import (
    Bout,
    ExclusionReason,
    build_bouts,
    exclude_bout,
    merge_bouts,
    relabel_bout,
    restore_bout,
    split_bout,
)
from app.domain.calibration import envelope_peak, restrict_to_calibrated
from app.domain.calibration_capture import parse_calibration_csv
from app.domain.calibration_record import CalibrationRecord, load_active
from app.domain.envelope_trace import build_trace
from app.domain.import_format import ImportFormat
from app.domain.metrics import CoContractionResult, TaskMetrics, compute_task_metrics, percent_cal
from app.domain.montage import MONTAGE
from app.domain.normalisation import ReferenceStatistics
from app.domain.ood_guard import get_ood_stats
from app.domain.own_peak import Reportable, own_peak, reportable, signal_check
from app.domain.ownership import load_owned_participant, verify_upload_object
from app.domain.personal_model import (
    RECORDINGS_NEEDED,
    PersonalModel,
    approved_labels,
    fit_personal_model,
)
from app.domain.session_capture import parse_session_csv
from app.domain.sessions import Session, SessionStatus, mark_approved, mark_segmented, new_session
from app.domain.signal import bandpass_filter, linear_envelope
from app.domain.signal_quality import check_signal
from app.domain.smoothing import smooth_labels
from app.domain.windowing import MODEL_SAMPLES, SAMPLING_RATE_HZ, window_peaks
from app.errors import (
    ErrorCode,
    MyoLensError,
    NotCalibrated,
    NotFound,
    RateLimited,
    SegmentationLocked,
    SegmentationNotApproved,
    SegmentationNotReady,
)
from app.middleware.rate_limit import (
    BUCKET_SEGMENT,
    BUCKET_SESSION_CREATE,
    InProcessRateLimiter,
    get_rate_limiter,
)
from app.routers.session_report import render_session_report_pdf
from app.routers.signal_warnings import SignalWarningOut
from app.serving.onnx_predictor import get_ensemble
from app.serving.pipeline import predict_session, reference_statistics, scaled_features
from app.serving.predictor import CLASSES

router = APIRouter(tags=["sessions"])


class InvalidCorrection(MyoLensError):
    """A bout correction request that is malformed, targets an uncalibrated task, or specifies
    an invalid split/merge -- an operator-fixable input error, not a programming error."""

    def __init__(self, message: str, details: list[dict] | None = None) -> None:
        super().__init__(
            status_code=422,
            code=ErrorCode.VALIDATION_FAILED,
            message=message,
            details=details or [],
        )


class NothingToUndo(MyoLensError):
    def __init__(self) -> None:
        super().__init__(
            status_code=409,
            code=ErrorCode.VALIDATION_FAILED,
            message="There is no correction left to undo in this recording.",
        )


class SessionCreate(BaseModel):
    #: Constrained for the same reason as SignRequest's: it is compared against the object
    #: name's own participant segment, and an unconstrained string there would make that
    #: comparison meaningless.
    participant_id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,64}$")
    #: Returned by POST /v1/uploads/sign. Verified -- shape, minting clinician, participant and
    #: byte size -- by verify_upload_object before anything is read from the bucket.
    object_name: str = Field(min_length=1, max_length=512)
    #: How the file is laid out, when it is an export rather than MyoLens's own format (ADR-013).
    import_format: ImportFormat | None = None
    #: What the clinician calls this recording, for telling many apart and for the data export.
    code: str | None = Field(default=None, pattern=r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")


class SegmentRequest(BaseModel):
    """What the operator knows about the recording. The body is optional."""

    #: Movements the participant performed. Omitted means any calibrated movement may appear.
    #: Naming them stops the model from labelling a movement that never happened.
    performed_tasks: list[Literal["DNS", "STDUP", "UPS", "WAK"]] | None = None
    #: Let the model learned from this participant's checked recordings vote, once there is one.
    use_checked: bool = True


class ApproveRequest(BaseModel):
    """What the reviewer states about the review. The body is optional."""

    #: Every bout was checked, and stretches that are none of the movements were excluded. Only
    #: such a session is learned from: unchecked labels made the scores worse (ADR-010).
    all_checked: bool = False


class SessionOut(BaseModel):
    id: str
    participant_id: str
    status: str
    #: Added with the retrieval routes. A list of recordings that cannot say *when* each one was
    #: made is a list of opaque ids, and this is the field the list is ordered by -- so the
    #: client can show the ordering it was given rather than take it on trust.
    created_at: datetime
    sample_count: int
    duration_seconds: float
    model_version: str | None
    calibration_version: int | None
    #: Only without a calibration: "familiar", "unfamiliar" or "not_checked".
    signal_check: str | None
    window_count: int | None
    performed_tasks: list[str] | None
    signal_warnings: list[SignalWarningOut]
    #: How many earlier checked recordings of this participant helped label this one.
    learned_from: int
    #: The file was an export in another layout, which MyoLens converted (ADR-013).
    converted: bool
    code: str | None

    @staticmethod
    def from_domain(session: Session) -> SessionOut:
        return SessionOut(
            id=session.id,
            participant_id=session.participant_id,
            status=session.status.value,
            created_at=session.created_at,
            sample_count=session.sample_count,
            duration_seconds=session.duration_seconds,
            model_version=session.model_version,
            calibration_version=session.calibration_version,
            signal_check=session.signal_check,
            window_count=session.window_count,
            performed_tasks=None
            if session.performed_tasks is None
            else list(session.performed_tasks),
            signal_warnings=[
                SignalWarningOut.from_domain(w) for w in session.signal_warnings or ()
            ],
            learned_from=len(session.learned_from),
            converted=session.import_format is not None,
            code=session.code,
        )


class BoutOut(BaseModel):
    id: str
    task: str
    #: Half-open window range. The client needs it to offer only real split points and only
    #: neighbours that can actually be merged.
    start_window: int
    end_window: int
    start_ms: float
    end_ms: float
    window_count: int
    mean_confidence: float
    flagged: bool
    flag_reasons: list[str]
    excluded: bool
    exclusion_reason: str | None
    corrected: bool
    original_task: str | None
    #: The movement that came second, so a close call can name both sides.
    runner_up: str | None
    checked: bool

    @staticmethod
    def from_domain(bout: Bout) -> BoutOut:
        return BoutOut(
            id=bout.id,
            task=bout.task,
            start_window=bout.start_window,
            end_window=bout.end_window,
            start_ms=bout.start_ms,
            end_ms=bout.end_ms,
            window_count=bout.window_count,
            mean_confidence=bout.mean_confidence,
            flagged=bout.flagged,
            flag_reasons=list(bout.flag_reasons),
            excluded=bout.excluded,
            exclusion_reason=bout.exclusion_reason,
            corrected=bout.corrected,
            original_task=bout.original_task,
            runner_up=bout.runner_up,
            checked=bout.checked,
        )


class UndoOut(BaseModel):
    """The correction that undo would take back next."""

    op: str
    start_ms: float


class SegmentationOut(BaseModel):
    session: SessionOut
    bouts: list[BoutOut]
    flagged_count: int
    #: The tasks a bout may be relabelled to, so the client never offers one E3 would refuse.
    calibrated_tasks: list[str]
    undo: UndoOut | None = None


class EnvelopeOut(BaseModel):
    """Muscle activity over the session, as a percentage of each channel's calibration peak, or of
    its own peak in the recording where there was no calibration."""

    session_id: str
    bin_ms: float
    channels: dict[str, list[float] | None]


class BoutCorrection(BaseModel):
    """A single review operation (E3-E6, and marking a bout checked).

    Exactly one operation per request -- fields not used by ``op`` are ignored rather than
    validated, keeping the operations' payloads simple instead of forcing a discriminated-union
    schema onto callers for what is, in practice, a handful of small and unrelated shapes."""

    op: Literal["relabel", "split", "merge", "exclude", "restore", "check", "uncheck"]
    task: str | None = None  # relabel: the new task
    at_window: int | None = None  # split: absolute window index the second half starts at
    neighbor_bout_id: str | None = None  # merge: the adjacent same-label bout to merge with
    reason: Literal["artefact", "transition", "unobserved"] | None = None  # exclude


class BoutCorrectionOut(BaseModel):
    bouts: list[BoutOut]
    removed_bout_ids: list[str]
    undo: UndoOut | None = None


class CoContractionOut(BaseModel):
    value: float | None
    windows_used: int
    windows_total: int
    #: A figure exists but cannot be trusted without a calibration, so it is not given (ADR-015).
    withheld: bool = False

    @staticmethod
    def from_domain(result: CoContractionResult) -> CoContractionOut:
        return CoContractionOut(
            value=result.value,
            windows_used=result.windows_used,
            windows_total=result.windows_total,
        )


class TaskMetricsOut(BaseModel):
    task: str
    bout_count: int
    bout_duration_total_s: float
    #: 9 values, %CAL, in montage channel order -- ``None`` where the calibration channel it
    #: would be divided by produced no usable signal (§3.3's amp_mean/amp_peak).
    amp_mean: list[float | None]
    amp_peak: list[float | None]
    #: ``None`` where the figure cannot be trusted without a calibration (ADR-015).
    duty_cycle: list[float | None]
    cci_knee: CoContractionOut
    cci_ankle: CoContractionOut
    model_confidence_mean: float
    correction_rate_pct: float

    @staticmethod
    def from_domain(metrics: TaskMetrics) -> TaskMetricsOut:
        return TaskMetricsOut(
            task=metrics.task,
            bout_count=metrics.bout_count,
            bout_duration_total_s=metrics.bout_duration_total_s,
            amp_mean=[_none_if_nan(v) for v in metrics.amp_mean],
            amp_peak=[_none_if_nan(v) for v in metrics.amp_peak],
            duty_cycle=list(metrics.duty_cycle),
            cci_knee=CoContractionOut.from_domain(metrics.cci_knee),
            cci_ankle=CoContractionOut.from_domain(metrics.cci_ankle),
            model_confidence_mean=metrics.model_confidence_mean,
            correction_rate_pct=metrics.correction_rate_pct,
        )


class SessionMetricsOut(BaseModel):
    """F1's §3.3 metric set, one entry per task with at least one approved (non-excluded) bout.

    A task the operator excluded every bout of, or that never appeared in this session at all,
    is simply absent from ``tasks`` -- there is nothing in §3.3 to compute for zero windows, and
    a zero-filled card would misread as a measured absence of activity rather than an absence of
    data.
    """

    session_id: str
    channels: list[str]  # the 9-channel montage, in order -- labels the amp_mean/amp_peak arrays
    flagged_count: int
    #: What the strengths are a percentage of: the calibration's peak or the recording's own.
    reference: Literal["calibration", "recording"] = "calibration"
    tasks: list[TaskMetricsOut]


StoreDep = Annotated[DocumentStore, Depends(get_document_store)]
UserDep = Annotated[CurrentUser, Depends(get_current_user)]
ObjectStoreDep = Annotated[ObjectStore, Depends(get_object_store)]
RateLimiterDep = Annotated[InProcessRateLimiter, Depends(get_rate_limiter)]


def _write_audit(store: DocumentStore, entry: audit.AuditEntry) -> None:
    store.set(COLLECTIONS.AUDIT, entry.id, entry.to_document())


def _commit(store: DocumentStore, entry: audit.AuditEntry, writes: list[Write]) -> None:
    """Apply a change and its audit entry together, so neither can exist without the other."""
    store.commit([*writes, Write(COLLECTIONS.AUDIT, entry.id, entry.to_document())])


def _bout_write(bout: Bout) -> Write:
    return Write(COLLECTIONS.BOUTS, bout.id, bout.to_document())


def _personal_model_writes(user: CurrentUser, model: PersonalModel) -> list[Write]:
    entry = audit.record(
        actor=user.uid,
        action="personal_model.learn",
        target_type="participant",
        target_id=model.participant_id,
        after={"sessionIds": list(model.session_ids), "tasks": list(model.tasks)},
    )
    return [
        Write(COLLECTIONS.PERSONAL_MODELS, model.participant_id, model.to_document()),
        Write(COLLECTIONS.AUDIT, entry.id, entry.to_document()),
    ]


def _load_session(store: DocumentStore, user: CurrentUser, session_id: str) -> Session:
    """Fetch a session, enforcing A3 through its owning participant -- the same not-found-vs-
    forbidden judgement call ``load_owned_participant`` makes, extended to a resource that is
    keyed by session id but scoped by participant."""
    doc = store.get(COLLECTIONS.SESSIONS, session_id)
    if doc is None:
        raise NotFound("session", session_id)
    session = Session.from_document(doc)
    load_owned_participant(store, user, session.participant_id)  # raises NotFound if not mine
    return session


def _load_bout(store: DocumentStore, session_id: str, bout_id: str) -> Bout:
    doc = store.get(COLLECTIONS.BOUTS, bout_id)
    if doc is None or doc["sessionId"] != session_id:
        raise NotFound("bout", bout_id)
    return Bout.from_document(doc)


def _calibrated_tasks(calibration: CalibrationRecord | None) -> tuple[str, ...]:
    """The movements that may be found. Every one without a calibration (ADR-015), but none when
    there is one that could not be used: its signal is known to be unsuitable."""
    if calibration is None:
        return CLASSES
    return tuple(
        task for task, summary in calibration.per_task.items() if summary.status == "calibrated"
    )


def _choices(store: DocumentStore, session: Session) -> tuple[str, ...]:
    """What a bout may be relabelled to. A session labelled without a calibration keeps every
    movement, even if the participant is calibrated later."""
    if session.status != SessionStatus.UPLOADED and session.calibration_version is None:
        return CLASSES
    return _calibrated_tasks(load_active(store, session.participant_id))


def _read_signal(objects: ObjectStore, session: Session) -> np.ndarray:
    """A registered session's samples, always read the way they were when it was uploaded."""
    return parse_session_csv(objects.read_bytes(session.source_object), session.import_format)


def _reference_statistics(
    calibration: CalibrationRecord, objects: ObjectStore
) -> ReferenceStatistics | None:
    """The calibration's statistics, recomputed from its recording if it predates storing them.

    ``None`` if that recording no longer exists. The session is then standardised by its own
    statistics, and says so.
    """
    if calibration.statistics is not None:
        return calibration.statistics
    if objects.size_bytes(calibration.source_object) is None:
        return None
    blocks = parse_calibration_csv(
        objects.read_bytes(calibration.source_object), calibration.import_format
    )
    return reference_statistics([b.signal for b in blocks if len(b.signal) >= MODEL_SAMPLES])


def _personal_model(
    store: DocumentStore, objects: ObjectStore, participant_id: str
) -> tuple[PersonalModel | None, bool]:
    """The participant's own model, and whether it was learned just now.

    Learned once, from the first checked recordings that hold at least two movements, and then
    kept. Every later session is therefore labelled by the same model, and no session it helped to
    label is ever learned from.
    """
    kept = PersonalModel.from_document(store.get(COLLECTIONS.PERSONAL_MODELS, participant_id))
    if kept is not None:
        return kept, False

    docs = store.query(COLLECTIONS.SESSIONS, participantId=participant_id, allChecked=True)
    labels: dict[str, np.ndarray] = {}
    recordings: list[Session] = []
    for session in sorted((Session.from_document(d) for d in docs), key=lambda s: s.created_at):
        bouts = [
            Bout.from_document(d) for d in store.query(COLLECTIONS.BOUTS, sessionId=session.id)
        ]
        movements = {bout.task for bout in bouts if not bout.excluded}
        if len(movements) < 2 or objects.size_bytes(session.source_object) is None:
            continue
        labels[session.id] = approved_labels(bouts, session.window_count or 0)
        recordings.append(session)
        if len(recordings) == RECORDINGS_NEEDED:
            break
    else:
        return None, False

    scaled = [scaled_features(_read_signal(objects, session)) for session in recordings]
    return (
        fit_personal_model(
            participant_id, list(labels), np.concatenate(scaled), np.concatenate([*labels.values()])
        ),
        True,
    )


def _load_calibration_version(
    store: DocumentStore, participant_id: str, version: int | None
) -> CalibrationRecord | None:
    """The *exact* calibration a session was segmented against (recorded on the session at
    segmentation time), not necessarily the participant's current active one -- a recalibration
    between segmentation and metrics computation must not silently change a locked session's
    %CAL reference out from under it. ``None`` for a session labelled without one.
    """
    if version is None:
        return None
    docs = store.query(COLLECTIONS.CALIBRATIONS, participantId=participant_id, version=version)
    if not docs:
        raise NotFound("calibration", f"{participant_id}@v{version}")
    return CalibrationRecord.from_document(docs[0])


def _none_if_nan(value: float) -> float | None:
    return None if math.isnan(value) else value


@router.post(
    "/v1/sessions",
    response_model=SessionOut,
    status_code=201,
    summary="Register an uploaded session recording",
)
def create_session(
    body: SessionCreate,
    user: UserDep,
    store: StoreDep,
    objects: ObjectStoreDep,
    limiter: RateLimiterDep,
) -> SessionOut:
    # C2: cheap per call, but each one commits the container to a download and a full parse.
    allowed, _remaining = limiter.check(user.uid, bucket=BUCKET_SESSION_CREATE)
    if not allowed:
        raise RateLimited(limiter.limit_for(BUCKET_SESSION_CREATE))

    participant = load_owned_participant(store, user, body.participant_id)

    # C3/C1: shape, minting clinician, participant and byte size, all before the download.
    verify_upload_object(objects, user, body.object_name, body.participant_id, "session")
    signal = parse_session_csv(
        objects.read_bytes(body.object_name), body.import_format
    )  # raises MontageRejected / SessionTooLong

    session = new_session(
        participant_id=participant.id,
        created_by=user.uid,
        source_object=body.object_name,
        sample_count=signal.shape[0],
        duration_seconds=signal.shape[0] / SAMPLING_RATE_HZ,
        signal_warnings=tuple(check_signal(signal)),
        import_format=body.import_format,
        code=body.code,
    )
    store.set(COLLECTIONS.SESSIONS, session.id, session.to_document())
    _write_audit(
        store,
        audit.record(
            actor=user.uid,
            action="session.create",
            target_type="session",
            target_id=session.id,
            after=session.to_document(),
        ),
    )
    return SessionOut.from_domain(session)


@router.get(
    "/v1/participants/{participant_id}/sessions",
    response_model=list[SessionOut],
    summary="List this participant's sessions, newest first",
)
def list_participant_sessions(
    participant_id: str, user: UserDep, store: StoreDep
) -> list[SessionOut]:
    """A3 is enforced by the participant, not the session: if the participant is not this
    clinician's, ``load_owned_participant`` raises NotFound and the sessions are never queried.

    Newest first because a clinician returning to a participant is almost always returning to the
    recording they just made, not the first one they ever made.
    """
    load_owned_participant(store, user, participant_id)
    docs = store.query(COLLECTIONS.SESSIONS, participantId=participant_id)
    sessions = sorted(
        (Session.from_document(d) for d in docs),
        key=lambda s: s.created_at,
        reverse=True,
    )
    return [SessionOut.from_domain(s) for s in sessions]


@router.get(
    "/v1/sessions",
    response_model=list[SessionOut],
    summary="List the sessions I uploaded, newest first",
)
def list_my_sessions(user: UserDep, store: StoreDep) -> list[SessionOut]:
    """What the home page needs to say which recordings still wait for a review.

    Only the caller's own uploads, for an admin too: this is a list of someone's own work. A
    recording whose participant was deleted, or is no longer theirs to open, is left out.
    """
    sessions = [
        Session.from_document(d) for d in store.query(COLLECTIONS.SESSIONS, createdBy=user.uid)
    ]
    readable: set[str] = set()
    for participant_id in {s.participant_id for s in sessions}:
        try:
            load_owned_participant(store, user, participant_id)
        except NotFound:
            continue
        readable.add(participant_id)
    mine = [s for s in sessions if s.participant_id in readable]
    return [
        SessionOut.from_domain(s) for s in sorted(mine, key=lambda s: s.created_at, reverse=True)
    ]


@router.get(
    "/v1/sessions/{session_id}",
    response_model=SegmentationOut,
    summary="Fetch one session and its bouts",
)
def get_session(session_id: str, user: UserDep, store: StoreDep) -> SegmentationOut:
    """Returns the same shape ``POST .../segment`` returns, deliberately: a caller reopening a
    session wants exactly what the caller who segmented it got, and two shapes for one thing is
    two things to keep in step.

    Bouts come back in temporal order -- ``start_window`` -- which is what a timeline needs.
    Review ordering (E2) is applied by the client, as it is everywhere else.

    An unsegmented session simply has no bouts; that is a state, not an error, and the ``status``
    field on the session says which one it is.
    """
    session = _load_session(store, user, session_id)
    bout_docs = store.query(COLLECTIONS.BOUTS, sessionId=session.id)
    bouts = sorted((Bout.from_document(d) for d in bout_docs), key=lambda b: b.start_window)
    return SegmentationOut(
        session=SessionOut.from_domain(session),
        bouts=[BoutOut.from_domain(b) for b in bouts],
        flagged_count=sum(1 for b in bouts if b.flagged),
        calibrated_tasks=list(_choices(store, session)),
        undo=_undo_out(_latest_correction(store, session.id)),
    )


@router.post(
    "/v1/sessions/{session_id}/segment",
    response_model=SegmentationOut,
    summary="Run automatic segmentation over an uploaded session",
)
def segment_session(
    session_id: str,
    user: UserDep,
    store: StoreDep,
    objects: ObjectStoreDep,
    limiter: RateLimiterDep,
    body: SegmentRequest | None = None,
) -> SegmentationOut:
    # I3: segmentation is the only genuinely expensive route -- checked first, before the
    # session even loads, so a caller over the ceiling is refused as cheaply as possible.
    settings = get_settings()
    allowed, _remaining = limiter.check(user.uid, bucket=BUCKET_SEGMENT)
    if not allowed:
        raise RateLimited(limiter.limit_for(BUCKET_SEGMENT))

    session = _load_session(store, user, session_id)
    # E7: approval is final. Without this check a second run reopened an approved session, added
    # a second set of bouts beside the reviewed ones, and left the old metrics cached.
    if session.status == SessionStatus.APPROVED:
        raise SegmentationLocked(session.id)

    calibration = load_active(store, session.participant_id)
    calibrated = _calibrated_tasks(calibration)
    if not calibrated:
        raise NotCalibrated(session.participant_id)
    requested = body.performed_tasks if body is not None else None
    performed = tuple(t for t in calibrated if requested is None or t in requested)
    if not performed:
        raise InvalidCorrection(
            "None of the movements selected for this session is calibrated for this participant.",
            details=[{"calibrated_tasks": list(calibrated)}],
        )

    personal, just_learned = (
        _personal_model(store, objects, session.participant_id)
        if settings.learn_from_checked and (body is None or body.use_checked)
        else (None, False)
    )

    # Never held in a variable: a ten-minute upload is about 100 MB that nothing needs once parsed.
    signal = _read_signal(objects, session)

    reference = (
        _reference_statistics(calibration, objects)
        if calibration is not None and settings.normalisation is Normalisation.BLEND
        else None
    )
    ensemble = get_ensemble(str(Path(settings.artefact_dir).resolve()))
    result = predict_session(signal, ensemble, reference, personal)
    prediction, envelope = result.prediction, result.envelope

    # D5: the output space is restricted to the calibrated movements the operator says were
    # performed, before
    # anything downstream (labels, confidence, smoothing, bouts) ever sees the probabilities.
    restricted = restrict_to_calibrated(prediction.probabilities, performed)

    # D6: average neighbouring windows, vote, then join very short bouts to a neighbour.
    labels = smooth_labels(restricted)

    # D7 + D8: bout construction and review flagging, against the restricted probabilities the
    # final labels came from.
    bouts = build_bouts(
        session.id,
        labels,
        restricted,
        review_lead=settings.review_lead,
    )

    amplitude = window_peaks(envelope)
    if calibration is None:
        peak = envelope_peak(amplitude)
        stats = get_ood_stats(str(Path(settings.artefact_dir).resolve()))
        check = signal_check(
            result.features, {bout.task for bout in bouts}, stats, settings.ood_threshold
        )
    else:
        peak, check = np.array(calibration.envelope_peak, dtype=np.float64), None

    updated = mark_segmented(
        session,
        model_version=prediction.model_version,
        model_hash=prediction.model_hash,
        calibration_version=None if calibration is None else calibration.version,
        signal_check=check,
        window_count=int(restricted.shape[0]),
        performed_tasks=performed,
        normalisation=(Normalisation.SESSION if reference is None else Normalisation.BLEND).value,
        learned_from=() if personal is None else personal.session_ids,
    )
    trace = build_trace(envelope, peak)

    # A repeat run replaces the earlier proposal. Its bouts, corrections included, stay in the
    # audit entry's ``before``.
    previous = store.query(COLLECTIONS.BOUTS, sessionId=session.id)
    corrections = store.query(COLLECTIONS.CORRECTIONS, sessionId=session.id)
    _commit(
        store,
        audit.record(
            actor=user.uid,
            action="session.segment",
            target_type="session",
            target_id=session.id,
            before={"status": session.status.value, "bouts": previous},
            after=updated.to_document(),
        ),
        [
            *(Write(COLLECTIONS.BOUTS, doc["id"], None) for doc in previous),
            *(Write(COLLECTIONS.CORRECTIONS, doc["id"], None) for doc in corrections),
            *(_bout_write(bout) for bout in bouts),
            Write(COLLECTIONS.SESSIONS, session.id, updated.to_document()),
            Write(COLLECTIONS.ENVELOPES, session.id, trace),
            *(_personal_model_writes(user, personal) if personal and just_learned else ()),
        ],
    )

    return SegmentationOut(
        session=SessionOut.from_domain(updated),
        bouts=[BoutOut.from_domain(b) for b in bouts],
        flagged_count=sum(1 for b in bouts if b.flagged),
        calibrated_tasks=list(calibrated),
    )


@router.get(
    "/v1/sessions/{session_id}/envelope",
    response_model=EnvelopeOut,
    summary="Down-sampled muscle activity for the review screen",
)
def get_session_envelope(
    session_id: str, user: UserDep, store: StoreDep, objects: ObjectStoreDep
) -> EnvelopeOut:
    """Written when the session is segmented. A session segmented before this existed is computed
    once, on first view, and then kept."""
    session = _load_session(store, user, session_id)
    if session.status == SessionStatus.UPLOADED:
        raise SegmentationNotReady(session.id)

    trace = store.get(COLLECTIONS.ENVELOPES, session.id)
    if trace is None:
        calibration = _load_calibration_version(
            store, session.participant_id, session.calibration_version
        )
        envelope = linear_envelope(bandpass_filter(_read_signal(objects, session)))
        peak = (
            envelope_peak(window_peaks(envelope))
            if calibration is None
            else np.array(calibration.envelope_peak, dtype=np.float64)
        )
        trace = build_trace(envelope, peak)
        store.set(COLLECTIONS.ENVELOPES, session.id, trace)
    return EnvelopeOut(session_id=session.id, **trace)


@router.patch(
    "/v1/sessions/{session_id}/bouts/{bout_id}",
    response_model=BoutCorrectionOut,
    summary="Correct one bout: relabel, split, merge, exclude or restore, or mark it checked",
)
def correct_bout(
    session_id: str, bout_id: str, body: BoutCorrection, user: UserDep, store: StoreDep
) -> BoutCorrectionOut:
    session = _load_session(store, user, session_id)
    if session.status == SessionStatus.UPLOADED:
        raise SegmentationNotReady(session.id)
    if session.status == SessionStatus.APPROVED:
        raise SegmentationLocked(session.id)

    bout = _load_bout(store, session.id, bout_id)

    if body.op in ("check", "uncheck"):
        # A note about the review, not a change to the segmentation, so there is nothing to undo.
        updated = replace(bout, checked=body.op == "check")
        entry = audit.record(
            actor=user.uid,
            action=f"bout.{body.op}",
            target_type="bout",
            target_id=bout.id,
            before={"checked": bout.checked},
            after={"checked": updated.checked},
        )
        _commit(store, entry, [_bout_write(updated)])
        latest = _latest_correction(store, session.id)
        return BoutCorrectionOut(
            bouts=[BoutOut.from_domain(updated)], removed_bout_ids=[], undo=_undo_out(latest)
        )

    if body.op == "split":
        if body.at_window is None:
            raise InvalidCorrection("split requires 'at_window'")
        try:
            first, second = split_bout(bout, body.at_window)
        except ValueError as exc:
            raise InvalidCorrection(str(exc)) from exc
        return _correct(
            store,
            user,
            op="split",
            old=[bout],
            new=[first, second],
            before=bout.to_document(),
            after={"first": first.to_document(), "second": second.to_document()},
        )

    if body.op == "merge":
        if body.neighbor_bout_id is None:
            raise InvalidCorrection("merge requires 'neighbor_bout_id'")
        neighbor = _load_bout(store, session.id, body.neighbor_bout_id)
        earlier, later = (
            (bout, neighbor) if bout.start_window < neighbor.start_window else (neighbor, bout)
        )
        try:
            merged = merge_bouts(earlier, later)
        except ValueError as exc:
            raise InvalidCorrection(str(exc)) from exc
        return _correct(
            store,
            user,
            op="merge",
            old=[earlier, later],
            new=[merged],
            before={"earlier": earlier.to_document(), "later": later.to_document()},
            after=merged.to_document(),
        )

    if body.op == "relabel":
        if body.task is None:
            raise InvalidCorrection("relabel requires 'task'")
        calibrated = _choices(store, session)
        if body.task not in calibrated:
            raise InvalidCorrection(
                f"'{body.task}' is not a task this participant is calibrated for",
                details=[{"task": body.task, "calibrated_tasks": list(calibrated)}],
            )
        updated = relabel_bout(bout, body.task)
    elif body.op == "exclude":
        if body.reason is None:
            raise InvalidCorrection("exclude requires 'reason'")
        updated = exclude_bout(bout, ExclusionReason(body.reason))
    else:
        updated = restore_bout(bout)
    return _correct(
        store,
        user,
        op=body.op,
        old=[bout],
        new=[updated],
        before=bout.to_document(),
        after=updated.to_document(),
    )


def _correct(
    store: DocumentStore,
    user: CurrentUser,
    *,
    op: str,
    old: list[Bout],
    new: list[Bout],
    before: dict,
    after: dict,
) -> BoutCorrectionOut:
    """Replace ``old`` with ``new``, with an audit entry and a record that undo can restore."""
    kept = {bout.id for bout in new}
    removed = [bout.id for bout in old if bout.id not in kept]
    correction = {
        "id": str(uuid4()),
        "sessionId": old[0].session_id,
        "op": op,
        "startMs": old[0].start_ms,
        "createdAt": datetime.now(UTC).isoformat(timespec="microseconds"),
        "before": [bout.to_document() for bout in old],
        "after": [bout.id for bout in new],
    }
    entry = audit.record(
        actor=user.uid,
        action=f"bout.{op}",
        target_type="bout",
        target_id=new[0].id,
        before=before,
        after=after,
    )
    _commit(
        store,
        entry,
        [
            *(_bout_write(bout) for bout in new),
            *(Write(COLLECTIONS.BOUTS, bout_id, None) for bout_id in removed),
            Write(COLLECTIONS.CORRECTIONS, correction["id"], correction),
        ],
    )
    return BoutCorrectionOut(
        bouts=[BoutOut.from_domain(bout) for bout in new],
        removed_bout_ids=removed,
        undo=_undo_out(correction),
    )


def _latest_correction(store: DocumentStore, session_id: str) -> dict | None:
    corrections = store.query(COLLECTIONS.CORRECTIONS, sessionId=session_id)
    return max(corrections, key=lambda c: c["createdAt"], default=None)


def _undo_out(correction: dict | None) -> UndoOut | None:
    if correction is None:
        return None
    return UndoOut(op=correction["op"], start_ms=correction["startMs"])


@router.post(
    "/v1/sessions/{session_id}/undo",
    response_model=BoutCorrectionOut,
    summary="Take back the latest correction (relabel, split, merge, exclude or restore)",
)
def undo_correction(session_id: str, user: UserDep, store: StoreDep) -> BoutCorrectionOut:
    """Corrections come back strictly in reverse order, so the bouts a correction replaced can
    always be put back without colliding with a later one."""
    session = _load_session(store, user, session_id)
    if session.status == SessionStatus.UPLOADED:
        raise SegmentationNotReady(session.id)
    if session.status == SessionStatus.APPROVED:
        raise SegmentationLocked(session.id)

    correction = _latest_correction(store, session.id)
    if correction is None:
        raise NothingToUndo()

    restored = [Bout.from_document(doc) for doc in correction["before"]]
    back = {bout.id for bout in restored}
    removed = [bout_id for bout_id in correction["after"] if bout_id not in back]
    replaced = [store.get(COLLECTIONS.BOUTS, bout_id) for bout_id in correction["after"]]
    entry = audit.record(
        actor=user.uid,
        action="bout.undo",
        target_type="bout",
        target_id=restored[0].id,
        before={"op": correction["op"], "bouts": [doc for doc in replaced if doc is not None]},
        after={"bouts": correction["before"]},
    )
    _commit(
        store,
        entry,
        [
            *(_bout_write(bout) for bout in restored),
            *(Write(COLLECTIONS.BOUTS, bout_id, None) for bout_id in removed),
            Write(COLLECTIONS.CORRECTIONS, correction["id"], None),
        ],
    )
    return BoutCorrectionOut(
        bouts=[BoutOut.from_domain(bout) for bout in restored],
        removed_bout_ids=removed,
        undo=_undo_out(_latest_correction(store, session.id)),
    )


@router.post(
    "/v1/sessions/{session_id}/approve",
    response_model=SessionOut,
    summary="Approve the segmentation -- the explicit gate before any metric exists (E7)",
)
def approve_session(
    session_id: str, user: UserDep, store: StoreDep, body: ApproveRequest | None = None
) -> SessionOut:
    session = _load_session(store, user, session_id)
    if session.status == SessionStatus.UPLOADED:
        raise SegmentationNotReady(session.id)
    if session.status == SessionStatus.APPROVED:
        raise SegmentationLocked(session.id)

    updated = mark_approved(session, all_checked=body is not None and body.all_checked)
    _commit(
        store,
        audit.record(
            actor=user.uid,
            action="session.approve",
            target_type="session",
            target_id=session.id,
            before={"status": SessionStatus.SEGMENTED.value},
            after=updated.to_document(),
        ),
        [Write(COLLECTIONS.SESSIONS, session.id, updated.to_document())],
    )
    return SessionOut.from_domain(updated)


def _withhold(task: TaskMetricsOut, allowed: Reportable) -> TaskMetricsOut:
    """Leave out the figures that do not hold without a calibration (ADR-015)."""
    withheld = {"value": None, "withheld": True}
    return task.model_copy(
        update={
            "cci_knee": task.cci_knee
            if allowed.cci_knee
            else task.cci_knee.model_copy(update=withheld),
            "cci_ankle": task.cci_ankle
            if allowed.cci_ankle
            else task.cci_ankle.model_copy(update=withheld),
            "duty_cycle": task.duty_cycle if allowed.duty_cycle else [None] * len(MONTAGE),
        }
    )


def _load_or_compute_metrics(
    session: Session, store: DocumentStore, objects: ObjectStore
) -> SessionMetricsOut:
    """F1's §3.3 metric set for an approved session -- shared by the metrics endpoint and the
    PDF export endpoint (G1) so both read exactly the same numbers, computed exactly once.

    Raises :class:`SegmentationNotApproved` (412) itself rather than leaving the gate to each
    caller -- FR-08/E7/F1 say no metric before approval, and a route that forgot to check first
    would otherwise read a stale or nonexistent cache entry as "nothing to report" instead of
    "not allowed yet".
    """
    bout_docs = store.query(COLLECTIONS.BOUTS, sessionId=session.id)
    bouts = sorted((Bout.from_document(d) for d in bout_docs), key=lambda b: b.start_window)
    flagged_count = sum(1 for b in bouts if b.flagged)

    if session.status != SessionStatus.APPROVED:
        raise SegmentationNotApproved(session.id, flagged_count)

    # Once approved, corrections are refused (SegmentationLocked) and the bouts underlying this
    # computation can never change again -- so the result is cached at COLLECTIONS.METRICS,
    # keyed by session id, and computed at most once per session.
    cached = store.get(COLLECTIONS.METRICS, session.id)
    if cached is not None:
        return SessionMetricsOut.model_validate(cached)

    calibration = _load_calibration_version(
        store, session.participant_id, session.calibration_version
    )

    # Recomputed from the source recording rather than persisted at segmentation time: D4
    # guarantees the pipeline is byte-identical for identical input, so the per-window envelope
    # this reproduces is exactly the one segmentation used, without a second array to keep in
    # sync with the bouts derived from it.
    signal = _read_signal(objects, session)
    filtered = bandpass_filter(signal)
    envelope = linear_envelope(filtered)
    amplitude = window_peaks(envelope)

    if amplitude.shape[0] != session.window_count:
        # Should be unreachable under D4's determinism guarantee -- the source object and the
        # pipeline are both fixed once a session is segmented. Surfacing this as an internal
        # error rather than silently truncating/padding is deliberate: a mismatch here means the
        # recording behind ``source_object`` changed after segmentation, and every metric below
        # would be reading windows against the wrong bout boundaries.
        raise MyoLensError(
            status_code=500,
            code=ErrorCode.INTERNAL,
            message="Recomputed window count does not match the segmented session.",
            details=[
                {
                    "expected": session.window_count,
                    "recomputed": int(amplitude.shape[0]),
                }
            ],
        )

    by_task: dict[str, list[Bout]] = {}
    for bout in bouts:
        if bout.excluded:
            continue
        by_task.setdefault(bout.task, []).append(bout)

    if calibration is not None:
        peak = np.array(calibration.envelope_peak, dtype=np.float64)
    elif by_task:
        # Excluded parts do not count: an artefact there would set the level for everything else.
        kept = [np.arange(b.start_window, b.end_window) for bs in by_task.values() for b in bs]
        peak = own_peak(amplitude, np.concatenate(kept))
    else:
        peak = np.zeros(len(MONTAGE))  # nothing is left to report
    amplitude_pct = percent_cal(amplitude, peak)

    tasks = [
        TaskMetricsOut.from_domain(compute_task_metrics(task, task_bouts, amplitude_pct))
        for task, task_bouts in sorted(by_task.items())
    ]
    if calibration is None:
        tasks = [_withhold(task, reportable(by_task)) for task in tasks]

    result = SessionMetricsOut(
        session_id=session.id,
        channels=list(MONTAGE),
        flagged_count=flagged_count,
        reference="recording" if calibration is None else "calibration",
        tasks=tasks,
    )
    store.set(COLLECTIONS.METRICS, session.id, result.model_dump())
    return result


@router.get(
    "/v1/sessions/{session_id}/metrics",
    response_model=SessionMetricsOut,
    summary="Compute the §3.3 metric set on an approved segmentation (F1)",
)
def get_session_metrics(
    session_id: str, user: UserDep, store: StoreDep, objects: ObjectStoreDep
) -> SessionMetricsOut:
    session = _load_session(store, user, session_id)
    return _load_or_compute_metrics(session, store, objects)


@router.get(
    "/v1/sessions/{session_id}/export",
    summary="Export a PDF report of the approved segmentation and its metrics (G1)",
)
def export_session(
    session_id: str, user: UserDep, store: StoreDep, objects: ObjectStoreDep
) -> Response:
    session = _load_session(store, user, session_id)
    participant = load_owned_participant(store, user, session.participant_id)
    # Same gate, same numbers as GET .../metrics -- this raises SegmentationNotApproved itself
    # if the session isn't approved yet, so the export can never show metrics the clinician
    # hasn't signed off on either.
    metrics = _load_or_compute_metrics(session, store, objects)

    bout_docs = store.query(COLLECTIONS.BOUTS, sessionId=session.id)
    bouts = sorted((Bout.from_document(d) for d in bout_docs), key=lambda b: b.start_window)
    calibration = _load_calibration_version(
        store, session.participant_id, session.calibration_version
    )

    pdf_bytes = render_session_report_pdf(
        participant_code=participant.code,
        session=session,
        calibration=calibration,
        bouts=bouts,
        metrics=metrics,
    )
    filename = f"myolens-session-{session.id}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
