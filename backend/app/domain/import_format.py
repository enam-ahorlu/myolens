"""Reading a recording as the equipment exported it (ADR-013).

The upload contract of ``montage.py`` is unchanged: nine named columns in a fixed order, 1920 Hz,
millivolts. This module brings another layout to that contract, from a description the operator
gave: which column holds which muscle, where the time is, the unit and the decimal mark.

Nothing is guessed here. A column is taken by its position, and its heading must still be the one
the operator saw, so a description saved from one export cannot silently misread another.
"""

from __future__ import annotations

import io
from fractions import Fraction
from typing import Any, Literal

import numpy as np
import pandas as pd
from pydantic import BaseModel, ConfigDict, Field, model_validator
from scipy.signal import firwin, resample_poly

from app.domain.csv_upload import decompress_bounded
from app.domain.montage import MONTAGE, N_CHANNELS
from app.domain.recording_checks import TIME_COLUMN
from app.domain.windowing import SAMPLING_RATE_HZ
from app.errors import RecordingRejected

#: Rates that passed the test behind ADR-013. 1000, 1111 and 1259 Hz each failed one of its rules.
MIN_RATE_HZ = 1500.0
MAX_RATE_HZ = 4000.0
#: Room for a clock that drifts or was rounded.
RATE_MARGIN = 0.005

LABEL_COLUMN = "label"

TO_MILLIVOLTS = {"V": 1e3, "mV": 1.0, "uV": 1e-3}


class Column(BaseModel):
    model_config = ConfigDict(extra="forbid")

    index: int = Field(ge=0, le=999)
    #: The heading as the operator saw it.
    name: str = Field(max_length=200)


class ImportFormat(BaseModel):
    """How an export is laid out, as stated by the operator."""

    model_config = ConfigDict(extra="forbid")

    #: Lines above the column headings.
    skip_lines: int = Field(default=0, ge=0, le=500)
    delimiter: Literal[",", ";", "\t"] = ","
    decimal: Literal[".", ","] = "."
    unit: Literal["V", "mV", "uV"]
    #: One column per muscle, in montage order.
    muscles: list[Column] = Field(min_length=N_CHANNELS, max_length=N_CHANNELS)
    time: Column | None = None
    time_unit: Literal["s", "ms"] = "s"
    #: Samples a second, needed only when the file has no time column.
    rate_hz: float | None = Field(default=None, ge=MIN_RATE_HZ, le=MAX_RATE_HZ)
    #: The movement of every sample. Calibrations only.
    label: Column | None = None

    @model_validator(mode="after")
    def _complete(self) -> ImportFormat:
        used = [c.index for c in (*self.muscles, self.time, self.label) if c is not None]
        if len(set(used)) != len(used):
            raise ValueError("one column cannot be used twice")
        if (self.time is None) == (self.rate_hz is None):
            raise ValueError("give either a time column or the sampling rate")
        if self.delimiter == self.decimal:
            raise ValueError("the decimal mark cannot also separate the columns")
        return self

    @staticmethod
    def from_document(doc: dict[str, Any] | None) -> ImportFormat | None:
        return None if doc is None else ImportFormat.model_validate(doc)


def _unreadable(message: str, reason: str) -> RecordingRejected:
    return RecordingRejected(message, [{"reason": reason}])


def read_export(raw_bytes: bytes, fmt: ImportFormat, max_bytes: int) -> pd.DataFrame:
    """The described columns under MyoLens's own names, in millivolts and seconds.

    The sampling rate is still the recording's own. :func:`to_serving_rate` changes that.
    """
    text = decompress_bounded(raw_bytes, max_bytes)
    options: dict[str, Any] = {
        "sep": fmt.delimiter,
        "decimal": fmt.decimal,
        "skiprows": fmt.skip_lines,
        "header": None,
        "skip_blank_lines": False,
        # Without this, a trailing separator makes pandas move every column one place along.
        "index_col": False,
        "encoding": "utf-8-sig",
        "encoding_errors": "replace",
    }
    wanted = {column.index: name for column, name in zip(fmt.muscles, MONTAGE, strict=True)}
    if fmt.time is not None:
        wanted[fmt.time.index] = TIME_COLUMN
    if fmt.label is not None:
        wanted[fmt.label.index] = LABEL_COLUMN

    try:
        headings = pd.read_csv(
            io.BytesIO(text), nrows=1, dtype=str, keep_default_na=False, **options
        ).iloc[0]
        for column in (*fmt.muscles, fmt.time, fmt.label):
            if column is None:
                continue
            found = str(headings.iloc[column.index]).strip() if column.index < len(headings) else ""
            if found != column.name.strip():
                raise _unreadable(
                    f"Column {column.index + 1} of this file is called '{found}', not "
                    f"'{column.name}'. Choose the file again and say what its columns hold.",
                    "column_changed",
                )
        # Headings are skipped, not parsed: exports often repeat one name over several columns.
        frame = pd.read_csv(
            io.BytesIO(text),
            usecols=sorted(wanted),
            names=list(range(len(headings))),
            **{**options, "skiprows": fmt.skip_lines + 1},
        )
    except RecordingRejected:
        raise
    except Exception as exc:
        raise _unreadable(
            "This file could not be read as a table with the layout you described.",
            "unparseable_csv",
        ) from exc

    frame = frame.rename(columns=wanted)
    signals = list(MONTAGE)
    # Exports pad the shorter of two sensors with empty cells, so the table can outlast the EMG.
    filled = np.flatnonzero(frame[signals].notna().any(axis=1).to_numpy())
    if filled.size == 0:
        raise _unreadable("The chosen muscle columns are empty.", "empty_columns")
    frame = frame.iloc[: filled[-1] + 1].copy()

    for name in [*signals, *([TIME_COLUMN] if fmt.time is not None else [])]:
        frame[name] = pd.to_numeric(frame[name], errors="coerce").astype(np.float64)
    frame[signals] *= TO_MILLIVOLTS[fmt.unit]
    if fmt.time is not None and fmt.time_unit == "ms":
        frame[TIME_COLUMN] /= 1e3
    if fmt.label is not None:
        frame[LABEL_COLUMN] = frame[LABEL_COLUMN].astype(str).str.strip().str.upper()
    return frame


def check_rate(rate: float) -> None:
    if not MIN_RATE_HZ * (1 - RATE_MARGIN) <= rate <= MAX_RATE_HZ * (1 + RATE_MARGIN):
        raise RecordingRejected(
            f"This recording was sampled at about {rate:.4g} Hz. MyoLens can use recordings "
            f"between {MIN_RATE_HZ:.0f} and {MAX_RATE_HZ:.0f} Hz. If that rate is wrong, check "
            "whether the time is in seconds or milliseconds.",
            [
                {
                    "reason": "sampling_rate",
                    "measured_hz": round(rate, 3),
                    "minimum_hz": MIN_RATE_HZ,
                    "maximum_hz": MAX_RATE_HZ,
                }
            ],
        )


def to_serving_rate(signal: np.ndarray, rate: float) -> np.ndarray:
    """Convert ``(n_samples, n_channels)`` to 1920 Hz, without shifting it in time.

    Left exactly as it is when the rates differ by under one part in ten thousand, which is 60 ms
    over the longest session. The filter passes everything up to 450 Hz at every accepted rate.
    """
    if abs(rate / SAMPLING_RATE_HZ - 1) < 1e-4:
        return signal
    ratio = Fraction(SAMPLING_RATE_HZ / rate).limit_denominator(1000)
    up, down = ratio.numerator, ratio.denominator
    if up == down:
        return signal
    widest = max(up, down)
    lowpass = firwin(2 * 32 * widest + 1, 1.0 / widest, window=("kaiser", 5.0))
    return resample_poly(signal, up, down, axis=0, window=lowpass, padtype="line")


__all__ = ["Column", "ImportFormat", "check_rate", "read_export", "to_serving_rate"]
