"""A down-sampled muscle-activity trace, so a reviewer can see the signal behind each bout.

The full envelope of a ten-minute session is over ten million values. A screen has about a
thousand columns, so each channel is reduced to at most ``MAX_POINTS`` bins. Each bin keeps its
peak, because averaging would flatten the short bursts a reviewer is looking for.
"""

from __future__ import annotations

import math

import numpy as np

from app.domain.metrics import percent_cal
from app.domain.montage import MONTAGE
from app.domain.windowing import SAMPLING_RATE_HZ

MAX_POINTS = 1200


def build_trace(envelope: np.ndarray, calibration_peak: np.ndarray) -> dict:
    """Reduce an ``(n_samples, 9)`` envelope to per-channel peaks, as a percentage of calibration.

    A channel with no usable calibration peak is ``None`` rather than a flat line, which would
    read as a silent muscle. The result is a map of lists because Firestore refuses nested arrays.
    """
    n_samples = envelope.shape[0]
    samples_per_bin = max(1, math.ceil(n_samples / MAX_POINTS))
    starts = np.arange(0, n_samples, samples_per_bin)
    peaks = np.maximum.reduceat(envelope, starts, axis=0)
    scaled = percent_cal(peaks, calibration_peak)

    return {
        "bin_ms": samples_per_bin / SAMPLING_RATE_HZ * 1000.0,
        "channels": {
            name: None
            if np.isnan(scaled[:, index]).any()
            else [round(float(value), 1) for value in scaled[:, index]]
            for index, name in enumerate(MONTAGE)
        },
    }
