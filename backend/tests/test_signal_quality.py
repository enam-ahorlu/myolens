"""Signal checks: each fault is named with its channel, and clean recordings stay quiet."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from app.domain.calibration_record import CalibrationRecord, new_calibration_record
from app.domain.montage import MONTAGE
from app.domain.sessions import Session, new_session
from app.domain.signal_quality import SignalFault, SignalWarning, check_signal

RATE = 1920
DEMO = Path(__file__).parents[1] / "artifacts" / "demo"


def _recording(seconds: int = 20) -> np.ndarray:
    """Noise with bursts, at muscle-signal strength in millivolts."""
    rng = np.random.default_rng(3)
    t = np.arange(seconds * RATE) / RATE
    bursts = 0.2 + np.clip(np.sin(2 * np.pi * t[:, None] + np.arange(9)), 0, None)
    return rng.normal(scale=0.03, size=(t.size, 9)) * bursts


def _hum(size: int, frequency: float) -> np.ndarray:
    return np.sin(2 * np.pi * frequency * np.arange(size) / RATE)


def test_a_clean_recording_gives_no_warning():
    assert check_signal(_recording()) == []


@pytest.mark.parametrize("path", sorted(DEMO.glob("*.csv.gz")), ids=lambda p: p.stem)
def test_the_demo_recordings_give_no_warning(path: Path):
    assert check_signal(pd.read_csv(path)[list(MONTAGE)].to_numpy(float)) == []


@pytest.mark.parametrize("channel", [0, 4, 8])
@pytest.mark.parametrize(
    ("fault", "damage"),
    [
        (SignalFault.DEAD, lambda x: np.zeros_like(x)),
        (SignalFault.DEAD, lambda x: x * 0.01),
        (SignalFault.DEAD, lambda x: np.where(np.arange(x.size) < 5 * RATE, 0.0, x)),
        (SignalFault.HUM, lambda x: x + 1.5 * x.std() * _hum(x.size, 50)),
        (SignalFault.HUM, lambda x: x + 1.5 * x.std() * _hum(x.size, 60)),
        (SignalFault.CLIPPING, lambda x: np.clip(x, *np.quantile(x, [0.005, 0.995]))),
    ],
    ids=["zero", "weak", "drops out", "hum 50", "hum 60", "clipped"],
)
def test_a_fault_is_named_with_its_channel(fault: SignalFault, damage, channel: int):
    signal = _recording()
    signal[:, channel] = damage(signal[:, channel])
    assert check_signal(signal) == [SignalWarning(fault, MONTAGE[channel])]


def test_a_copied_channel_names_both():
    signal = _recording()
    signal[:, 6] = 1.2 * signal[:, 2]
    assert check_signal(signal) == [
        SignalWarning(SignalFault.COPIED, MONTAGE[2]),
        SignalWarning(SignalFault.COPIED, MONTAGE[6]),
    ]


@pytest.mark.parametrize("factor", [1e-3, 1e3], ids=["volts", "microvolts"])
def test_other_units_are_noticed(factor: float):
    assert check_signal(_recording() * factor) == [SignalWarning(SignalFault.UNITS, None)]


def test_a_recording_under_one_second_is_not_judged():
    assert check_signal(np.zeros((RATE - 1, 9))) == []


def test_warnings_survive_storage_and_old_documents_have_none():
    warnings = (SignalWarning(SignalFault.HUM, MONTAGE[1]), SignalWarning(SignalFault.UNITS, None))
    session = new_session(
        participant_id="p",
        created_by="u",
        source_object="o",
        sample_count=1,
        duration_seconds=1.0,
        signal_warnings=warnings,
    )
    record = new_calibration_record(
        participant_id="p",
        version=1,
        created_by="u",
        source_object="o",
        per_task={},
        envelope_peak=(1.0,) * 9,
        mahalanobis=1.0,
        difficulty_band="low",
        ood_flag=False,
        signal_warnings=warnings,
    )
    for item, kind in ((session, Session), (record, CalibrationRecord)):
        document = item.to_document()
        assert kind.from_document(document).signal_warnings == warnings
        del document["signalWarnings"]
        assert kind.from_document(document).signal_warnings is None
