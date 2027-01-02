"""Parsing an uploaded session recording (D2/D3, SRS §4.2 D).

Simpler than ``calibration_capture``'s parser: a session upload carries no ``label`` column and
is treated as a single continuous recording, never split into blocks. That distinction matters
for ``app.domain.signal.bandpass_filter`` -- a zero-phase filter that must run over one
uninterrupted recording (D4), not per-block the way a calibration capture's contiguous task runs
are, because there is no task boundary here to protect the filter's edges from.
"""

from __future__ import annotations

import numpy as np

from app.config import get_settings
from app.domain.csv_upload import read_upload_frame
from app.domain.import_format import ImportFormat, check_rate, read_export, to_serving_rate
from app.domain.montage import validate_montage
from app.domain.recording_checks import (
    TIME_COLUMN,
    check_sampling_clock,
    extract_signal,
    measure_rate,
)
from app.domain.windowing import MAX_SESSION_SECONDS, SAMPLING_RATE_HZ, exceeds_duration_cap
from app.errors import MontageRejected, RecordingRejected, SessionTooLong


def parse_session_csv(raw_bytes: bytes, fmt: ImportFormat | None = None) -> np.ndarray:
    """Parse an uploaded session recording into a ``(n_samples, 9)`` montage-ordered signal.

    Raises :class:`MontageRejected` (409, D3) for a channel mismatch,
    :class:`~app.errors.RecordingRejected` (422) for a wrong sampling rate or missing samples, and
    :class:`SessionTooLong` (413, D2) for a recording beyond the ten-minute cap -- both upload
    defects a clinician can fix by re-exporting or splitting the recording, not programming
    errors.

    With ``fmt`` the file is an export in another layout, and is converted (ADR-013).
    """
    if fmt is not None:
        frame = read_export(raw_bytes, fmt, get_settings().max_upload_bytes)
        rate = fmt.rate_hz or measure_rate(frame, continuous=True)
        if rate is None:
            raise RecordingRejected("This recording is empty.", [{"reason": "empty"}])
        check_rate(rate)
        # Checked before converting as well, so an overlong file costs no conversion.
        if len(frame) / rate > MAX_SESSION_SECONDS + 1:
            raise SessionTooLong(len(frame) / rate, MAX_SESSION_SECONDS)
        signal = to_serving_rate(extract_signal(frame, first_row=fmt.skip_lines + 2), rate)
        if exceeds_duration_cap(signal.shape[0]):
            raise SessionTooLong(signal.shape[0] / SAMPLING_RATE_HZ, MAX_SESSION_SECONDS)
        return signal

    frame = read_upload_frame(raw_bytes, get_settings().max_upload_bytes)

    channel_columns = [c for c in frame.columns if c != TIME_COLUMN]
    violations = validate_montage(channel_columns)
    if violations:
        raise MontageRejected([v.as_dict() for v in violations])

    check_sampling_clock(frame, continuous=True)
    signal = extract_signal(frame)

    if exceeds_duration_cap(signal.shape[0]):
        raise SessionTooLong(signal.shape[0] / SAMPLING_RATE_HZ, MAX_SESSION_SECONDS)

    return signal
