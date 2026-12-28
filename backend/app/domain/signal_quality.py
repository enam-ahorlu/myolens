"""Per-channel checks on the raw signal of an upload: faults that lower accuracy in silence.

A recording with mains hum, a dead electrode or a copied column passes the montage and clock
checks and is then segmented as if nothing were wrong. These checks only warn. They never refuse
an upload and never change the signal the models see.

The limits were set on five people of MyPredict 1 and tested on five others and on the 520
recordings of Santuz et al., with faults added one at a time. Every added dead, clipped or copied
channel and every added hum was named, except one weak-noise channel in 520. Loose electrodes are
caught only when they drive the amplifier to its limit.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum
from typing import Any

import numpy as np
from scipy.signal import welch

from app.domain.montage import MONTAGE
from app.domain.windowing import SAMPLING_RATE_HZ


class SignalFault(StrEnum):
    DEAD = "dead"
    HUM = "hum"
    CLIPPING = "clipping"
    COPIED = "copied"
    UNITS = "units"


@dataclass(frozen=True)
class SignalWarning:
    fault: SignalFault
    #: Montage name, or ``None`` when the warning is about the whole recording.
    channel: str | None

    def to_document(self) -> dict[str, Any]:
        return {"fault": self.fault.value, "channel": self.channel}

    @staticmethod
    def from_document(doc: dict[str, Any]) -> SignalWarning:
        return SignalWarning(fault=SignalFault(doc["fault"]), channel=doc["channel"])


BAND_HZ = (20.0, 450.0)
#: Strength in the EMG band below this share of the other channels' median means no contact.
MIN_RELATIVE_STRENGTH = 0.02
#: Highest accepted share of a channel's in-band power on the mains lines.
MAX_HUM_SHARE = 0.10
MAINS_HZ = (50.0, 60.0)
MAINS_LINES = 5
#: Highest accepted share of samples resting at the channel's own extremes.
MAX_CLIPPED_SHARE = 0.005
MAX_CORRELATION = 0.99
#: Median channel strength of a recording in millivolts. 50 people walking, climbing and standing
#: up lie between 0.010 and 0.069, and running reaches 0.38. Volts and microvolts fall outside.
PLAUSIBLE_MILLIVOLTS = (0.002, 2.0)


def check_signal(signal: np.ndarray) -> list[SignalWarning]:
    """Warnings for a raw ``(n_samples, 9)`` montage-ordered recording, in channel order."""
    second = int(SAMPLING_RATE_HZ)
    n_samples, n_channels = signal.shape
    if n_samples < second:
        return []

    strength = np.empty(n_channels)
    hum = np.empty(n_channels)
    clipped = np.empty(n_channels)
    flat = np.empty(n_channels, dtype=bool)
    # One channel at a time: a ten-minute recording is large, and the service has little memory.
    for index in range(n_channels):
        channel = signal[:, index]
        pieces = channel[: n_samples // second * second].reshape(-1, second)
        flat[index] = bool((np.ptp(pieces, axis=1) == 0).any())
        low, high = channel.min(), channel.max()
        margin = 1e-3 * (high - low)
        clipped[index] = ((channel >= high - margin) | (channel <= low + margin)).mean()
        strength[index], hum[index] = _strength_and_hum(channel)

    dead = flat.copy()
    for index in range(n_channels):
        others = float(np.median(np.delete(strength, index)))
        dead[index] |= strength[index] < MIN_RELATIVE_STRENGTH * others

    copied = _highest_correlation(signal) > MAX_CORRELATION
    found: list[SignalWarning] = []
    for index in range(n_channels):
        name = MONTAGE[index]
        if dead[index]:  # nothing else can be said about a channel with no signal
            found.append(SignalWarning(SignalFault.DEAD, name))
            continue
        if hum[index] > MAX_HUM_SHARE:
            found.append(SignalWarning(SignalFault.HUM, name))
        if clipped[index] > MAX_CLIPPED_SHARE:
            found.append(SignalWarning(SignalFault.CLIPPING, name))
        if copied[index]:
            found.append(SignalWarning(SignalFault.COPIED, name))

    lowest, highest = PLAUSIBLE_MILLIVOLTS
    if not lowest <= float(np.median(strength)) <= highest:
        found.append(SignalWarning(SignalFault.UNITS, None))
    return found


def _strength_and_hum(channel: np.ndarray) -> tuple[float, float]:
    """Root of the in-band power, and the share of that power standing out on the mains lines."""
    frequency, power = welch(
        channel - channel.mean(), SAMPLING_RATE_HZ, nperseg=int(SAMPLING_RATE_HZ)
    )
    total = float(power[(frequency >= BAND_HZ[0]) & (frequency <= BAND_HZ[1])].sum())
    if total <= 0.0:
        return 0.0, 0.0
    lines = []
    for base in MAINS_HZ:
        excess = 0.0
        for multiple in range(1, MAINS_LINES + 1):
            distance = np.abs(frequency - base * multiple)
            line = distance <= 1
            beside = (distance > 2) & (distance <= 6)
            excess += max(float(power[line].sum() - np.median(power[beside]) * line.sum()), 0.0)
        lines.append(excess)
    return total**0.5, max(lines) / total


def _highest_correlation(signal: np.ndarray) -> np.ndarray:
    """For each channel, its largest absolute correlation with any other channel."""
    centred = signal - signal.mean(axis=0)
    products = centred.T @ centred
    scale = np.sqrt(np.diag(products))
    scale = np.where(scale > 0, scale, np.inf)
    correlation = np.abs(products / np.outer(scale, scale))
    np.fill_diagonal(correlation, 0.0)
    return correlation.max(axis=1)
