"""Recordings in the layout of the equipment that made them (ADR-013)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest
from pydantic import ValidationError

from app.domain.calibration_capture import parse_calibration_csv
from app.domain.import_format import Column, ImportFormat, to_serving_rate
from app.domain.session_capture import parse_session_csv
from app.errors import MontageRejected, RecordingRejected, SessionTooLong

#: The order the electrodes were plugged in, unlike the montage's.
ORDER = [4, 0, 8, 2, 6, 1, 7, 3, 5]


def _tones(rate: float, seconds: float = 2.0) -> np.ndarray:
    """A different tone for each muscle, in millivolts."""
    t = np.arange(round(rate * seconds)) / rate
    return np.column_stack(
        [0.1 * (c + 1) * np.sin(2 * np.pi * (40 * c + 30) * t) for c in range(9)]
    )


def _export(rate: float = 2000.0, *, sep: str = ",", decimal: str = ".", seconds: float = 2.0):
    """An export with two lines of notes, the muscles out of order, a repeated heading, volts."""
    signal = _tones(rate, seconds)
    table = pd.DataFrame(signal[:, ORDER] / 1e3)
    table.insert(0, "t", np.arange(len(signal)) / rate)
    table.insert(1, "acc", 9.81)
    headings = ["X[s]", "ACC"] + ["EMG"] * 9
    body = table.to_csv(index=False, header=False, sep=sep, decimal=decimal)
    text = f"Label: one\nLabel: two\n{sep.join(headings)}\n{body}"
    fmt = ImportFormat(
        skip_lines=2,
        delimiter=sep,
        decimal=decimal,
        unit="V",
        muscles=[Column(index=2 + ORDER.index(m), name="EMG") for m in range(9)],
        time=Column(index=0, name="X[s]"),
    )
    return text, fmt


@pytest.mark.parametrize("rate", [1500.0, 1925.926, 2000.0, 2148.148, 4000.0])
def test_an_export_gives_the_signal_it_was_made_from(rate: float):
    text, fmt = _export(rate)
    signal = parse_session_csv(text.encode(), fmt)
    expected = _tones(1920.0)
    n = min(len(signal), len(expected))
    assert abs(len(signal) - len(expected)) <= 2
    assert np.allclose(signal[200 : n - 200], expected[200 : n - 200], atol=0.01)


def test_semicolons_and_decimal_commas():
    text, fmt = _export(sep=";", decimal=",")
    plain, plain_fmt = _export()
    assert np.allclose(
        parse_session_csv(text.encode(), fmt), parse_session_csv(plain.encode(), plain_fmt)
    )


def test_a_separator_at_the_end_of_each_line_moves_no_column():
    text, fmt = _export()
    notes, rows = text.split("EMG\n", 1)
    trailing = notes + "EMG\n" + rows.replace("\n", ",\n")
    assert np.array_equal(
        parse_session_csv(trailing.encode(), fmt), parse_session_csv(text.encode(), fmt)
    )


def test_empty_cells_after_the_muscles_end_are_dropped_but_a_gap_is_refused():
    text, fmt = _export()
    padded = text + "9,9.81" + "," * 9 + "\n"
    assert np.array_equal(
        parse_session_csv(padded.encode(), fmt), parse_session_csv(text.encode(), fmt)
    )
    lines = text.split("\n")
    lines[10] = lines[10].rsplit(",", 1)[0] + ","
    with pytest.raises(RecordingRejected) as caught:
        parse_session_csv("\n".join(lines).encode(), fmt)
    assert caught.value.details[0]["first_row"] == 11


def test_a_changed_heading_is_refused():
    text, fmt = _export()
    with pytest.raises(RecordingRejected) as caught:
        parse_session_csv(
            text.replace("X[s],ACC", "X[s],EMG9").replace("EMG,EMG", "VL,EMG", 1).encode(), fmt
        )
    assert caught.value.details[0]["reason"] == "column_changed"


@pytest.mark.parametrize("rate", [148.0, 1259.0, 5000.0])
def test_a_rate_outside_the_tested_range_is_refused(rate: float):
    text, fmt = _export(rate, seconds=4.0)
    with pytest.raises(RecordingRejected) as caught:
        parse_session_csv(text.encode(), fmt)
    assert caught.value.details[0]["reason"] == "sampling_rate"


def test_milliseconds_and_a_stated_rate():
    text, fmt = _export()
    expected = parse_session_csv(text.encode(), fmt)
    stated = fmt.model_copy(update={"time": None, "rate_hz": 2000.0})
    assert np.allclose(parse_session_csv(text.encode(), stated), expected, atol=1e-6)
    with pytest.raises(RecordingRejected):
        parse_session_csv(text.encode(), fmt.model_copy(update={"time_unit": "ms"}))


def test_the_ten_minute_limit_still_holds(monkeypatch: pytest.MonkeyPatch):
    from app.domain import session_capture

    monkeypatch.setattr(session_capture, "MAX_SESSION_SECONDS", 0)
    text, fmt = _export()
    with pytest.raises(SessionTooLong):
        parse_session_csv(text.encode(), fmt)


def test_a_calibration_is_converted_block_by_block():
    text, fmt = _export()
    lines = text.strip().split("\n")
    lines[2] += ",move"
    half = (len(lines) - 3) // 2
    for i in range(3, len(lines)):
        lines[i] += ",wak" if i - 3 < half else ",UPS"
    labelled = fmt.model_copy(update={"label": Column(index=11, name="move")})
    blocks = parse_calibration_csv("\n".join(lines).encode(), labelled)
    assert [b.task for b in blocks] == ["WAK", "UPS"]
    assert np.allclose(blocks[0].signal, to_serving_rate(_tones(2000.0)[:half], 2000.0), atol=1e-9)
    with pytest.raises(MontageRejected):
        parse_calibration_csv(text.encode(), fmt)


def test_a_description_must_be_complete():
    _, fmt = _export()
    good = fmt.model_dump()
    assert ImportFormat.from_document(good) == fmt
    for change in (
        {"time": None},
        {"rate_hz": 2000.0},
        {"muscles": good["muscles"][:8]},
        {"muscles": [good["muscles"][0]] * 9},
        {"decimal": ","},
    ):
        with pytest.raises(ValidationError):
            ImportFormat.model_validate({**good, **change})
