"""Sampling-rate, continuity and missing-value checks on both upload paths."""

from __future__ import annotations

import io

import numpy as np
import pandas as pd
import pytest

from app.domain.calibration_capture import parse_calibration_csv
from app.domain.montage import MONTAGE
from app.domain.session_capture import parse_session_csv
from app.errors import RecordingRejected

RNG = np.random.default_rng(7)


def _frame(n: int = 4000, rate: float = 1920.0) -> pd.DataFrame:
    frame = pd.DataFrame(RNG.normal(size=(n, len(MONTAGE))), columns=list(MONTAGE))
    frame.insert(0, "Time", np.arange(n) / rate)
    return frame


def _csv(frame: pd.DataFrame) -> bytes:
    buffer = io.BytesIO()
    frame.to_csv(buffer, index=False)
    return buffer.getvalue()


@pytest.mark.parametrize("rate", [1000.0, 1500.0, 2000.0, 2148.0])
def test_another_sampling_rate_is_refused(rate: float):
    with pytest.raises(RecordingRejected) as caught:
        parse_session_csv(_csv(_frame(rate=rate)))
    assert caught.value.details[0]["reason"] == "sampling_rate"


@pytest.mark.parametrize("decimals", [3, 4, 6])
def test_rounded_timestamps_are_still_read_as_1920_hz(decimals: int):
    frame = _frame()
    frame["Time"] = frame["Time"].round(decimals)
    assert parse_session_csv(_csv(frame)).shape == (4000, 9)


def test_a_recording_without_a_time_column_is_still_accepted():
    assert parse_session_csv(_csv(_frame().drop(columns="Time"))).shape == (4000, 9)


def test_a_clock_in_milliseconds_is_refused():
    frame = _frame()
    frame["Time"] *= 1000.0
    with pytest.raises(RecordingRejected):
        parse_session_csv(_csv(frame))


def test_a_constant_clock_is_refused():
    frame = _frame()
    frame["Time"] = 0.0
    with pytest.raises(RecordingRejected) as caught:
        parse_session_csv(_csv(frame))
    assert caught.value.details[0]["reason"] == "invalid_time_column"


def test_a_session_with_a_break_is_refused():
    frame = _frame()
    frame.loc[2000:, "Time"] += 3.0
    with pytest.raises(RecordingRejected) as caught:
        parse_session_csv(_csv(frame))
    assert caught.value.details[0]["reason"] == "discontinuous"


def test_a_calibration_may_restart_its_clock_between_blocks():
    frame = _frame()
    frame.loc[2000:, "Time"] -= frame.loc[2000, "Time"]
    frame["label"] = ["WAK"] * 2000 + ["UPS"] * 2000
    assert [b.task for b in parse_calibration_csv(_csv(frame))] == ["WAK", "UPS"]


@pytest.mark.parametrize("bad", [np.nan, np.inf, "n/a?"])
def test_a_bad_value_is_refused_with_its_location(bad: object):
    frame = _frame().astype(object)
    frame.loc[10, MONTAGE[3]] = bad
    with pytest.raises(RecordingRejected) as caught:
        parse_session_csv(_csv(frame))
    detail = caught.value.details[0]
    assert (detail["channel"], detail["first_row"]) == (MONTAGE[3], 12)
