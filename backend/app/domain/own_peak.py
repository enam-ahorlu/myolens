"""Sessions of a participant with no calibration (ADR-015).

Each muscle is then measured against its own peak in the recording itself. What may be reported
depends on which movements the recording holds, because a muscle that never works hard there has
a peak that is too low. The cases below are the ones that passed a test with rules set beforehand.
"""

from __future__ import annotations

from collections.abc import Collection
from dataclasses import dataclass

import numpy as np

from app.domain.calibration import envelope_peak, mahalanobis_distance
from app.serving.predictor import CLASSES


@dataclass(frozen=True)
class Reportable:
    cci_knee: bool
    cci_ankle: bool
    duty_cycle: bool


def reportable(movements: Collection[str]) -> Reportable:
    """Which figures hold without a calibration, given the movements in the recording."""
    everything = set(movements) == set(CLASSES)
    return Reportable(
        cci_knee=everything,
        cci_ankle=everything or set(movements) == {"WAK"},
        duty_cycle=everything,
    )


def own_peak(amplitude: np.ndarray, movement_windows: np.ndarray) -> np.ndarray:
    """Each muscle's peak over the windows that count, as the calibration's peak is taken."""
    return envelope_peak(amplitude[movement_windows])


def signal_check(
    scaled_features: np.ndarray,
    movements: Collection[str],
    stats: tuple[np.ndarray, np.ndarray],
    threshold: float,
) -> str:
    """Whether the recording resembles the training data: familiar, unfamiliar or not_checked.

    A recording of few movements looks unfamiliar even when nothing is wrong with it, so the
    check needs at least walking and sit to stand.
    """
    if not {"WAK", "STDUP"} <= set(movements):
        return "not_checked"
    return (
        "unfamiliar" if mahalanobis_distance(scaled_features, *stats) >= threshold else "familiar"
    )
