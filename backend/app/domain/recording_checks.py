"""Checks on the samples of an uploaded recording, shared by both upload paths.

The montage check looks at column names only. Two defects used to pass it:

* **A different sampling rate.** Nothing read the ``Time`` column, so a 1000 Hz export was
  accepted and treated as 1920 Hz. Every window then spanned 480 ms instead of 250 ms, every
  reported time was wrong by the same factor, and no error was raised.
* **Missing or non-numeric values.** One blank cell passed registration and then failed as an
  unlabelled 500 inside the bandpass filter.

Both are refused rather than repaired. Resampling and interpolation change the signal the models
see, and neither has been validated against them.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from app.domain.montage import MONTAGE
from app.domain.windowing import SAMPLING_RATE_HZ
from app.errors import RecordingRejected

TIME_COLUMN = "Time"

#: Accepted relative deviation from 1920 Hz. Wide enough for clock drift and rounded timestamps,
#: narrow enough to refuse 2000 Hz (4.2% away), the nearest common acquisition rate.
SAMPLING_RATE_TOLERANCE = 0.01

#: Longest accepted jump between consecutive samples of a continuous recording. Beyond it the
#: samples are not contiguous, and filtering across the break would invent signal.
MAX_GAP_SECONDS = 0.010


def extract_signal(frame: pd.DataFrame, *, first_row: int = 2) -> np.ndarray:
    """Return the nine channels, montage-ordered, or refuse if any value is missing.

    The caller must have validated the montage already. ``first_row`` is the line of the file that
    holds the first sample, as a spreadsheet counts.
    """
    channels = frame[list(MONTAGE)]
    if not all(pd.api.types.is_numeric_dtype(dtype) for dtype in channels.dtypes):
        channels = channels.apply(pd.to_numeric, errors="coerce")
    signal = channels.to_numpy(dtype=np.float64)

    invalid = ~np.isfinite(signal)
    if invalid.any():
        details = [
            {
                "reason": "missing_values",
                "channel": MONTAGE[index],
                "count": int(invalid[:, index].sum()),
                "first_row": int(invalid[:, index].argmax()) + first_row,
            }
            for index in np.flatnonzero(invalid.any(axis=0))
        ]
        first = details[0]
        raise RecordingRejected(
            f"This recording has {int(invalid.sum())} missing or non-numeric values. The first "
            f"is in '{first['channel']}', row {first['first_row']}. Export it again without gaps; "
            "MyoLens does not fill in missing signal.",
            details,
        )
    return signal


def measure_rate(frame: pd.DataFrame, *, continuous: bool) -> float | None:
    """Samples a second according to the ``Time`` column, or ``None`` without one.

    Refuses a clock that cannot be read and, for a ``continuous`` recording, one that jumps.
    """
    if TIME_COLUMN not in frame.columns or len(frame) < 2:
        return None

    time = pd.to_numeric(frame[TIME_COLUMN], errors="coerce").to_numpy(dtype=np.float64)
    if not np.isfinite(time).all():
        raise RecordingRejected(
            "The Time column has missing or non-numeric values. It must hold seconds.",
            [{"reason": "invalid_time_column"}],
        )

    steps = np.diff(time)
    # The mean of ordinary steps, not the median: timestamps rounded to the millisecond alternate
    # between 0 and 1 ms, and their median describes neither. The percentile drops the few jumps
    # between blocks.
    forward = steps[steps >= 0.0]
    ordinary = forward[forward <= np.percentile(forward, 99)] if forward.size else forward
    mean_step = float(ordinary.mean()) if ordinary.size else 0.0
    if mean_step <= 0.0:
        raise RecordingRejected(
            "The Time column does not increase, so the sampling rate cannot be confirmed.",
            [{"reason": "invalid_time_column"}],
        )

    if continuous:
        breaks = np.flatnonzero((steps < 0.0) | (steps > MAX_GAP_SECONDS))
        if breaks.size:
            at = float(time[breaks[0]])
            raise RecordingRejected(
                f"This recording is not continuous. Its clock jumps {breaks.size} time(s), first "
                f"after {at:.3f} s. Upload each continuous part as its own session.",
                [{"reason": "discontinuous", "count": int(breaks.size), "first_at_s": at}],
            )

    return 1.0 / mean_step


def check_sampling_clock(frame: pd.DataFrame, *, continuous: bool) -> None:
    """Refuse a recording whose ``Time`` column shows it was not sampled at 1920 Hz.

    ``Time`` is optional in the upload format. Without it the rate cannot be checked and is taken
    on trust, as before.

    ``continuous`` is true for a session. A calibration is made of separate blocks whose clocks may
    restart or jump, so only its rate is checked.
    """
    rate = measure_rate(frame, continuous=False)
    if rate is None:
        return
    if abs(rate - SAMPLING_RATE_HZ) > SAMPLING_RATE_TOLERANCE * SAMPLING_RATE_HZ:
        raise RecordingRejected(
            f"This recording was sampled at about {rate:.4g} Hz according to its Time column "
            f"(in seconds). MyoLens needs {SAMPLING_RATE_HZ:.0f} Hz. At another rate every "
            "movement time and result would be wrong.",
            [
                {
                    "reason": "sampling_rate",
                    "measured_hz": round(rate, 3),
                    "expected_hz": SAMPLING_RATE_HZ,
                }
            ],
        )

    if continuous:
        measure_rate(frame, continuous=True)


__all__ = ["TIME_COLUMN", "check_sampling_clock", "extract_signal", "measure_rate"]
