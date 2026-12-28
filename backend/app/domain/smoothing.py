"""Temporal smoothing of per-window predictions (D6, SRS §5.8.1, §5.13).

Two passes, in order: each window's probabilities are averaged with those of its neighbours
(nine windows, 1.25 s), then a five-window majority vote runs over the resulting labels.

Until December 2026 there was no averaging, and the vote was followed by a per-class minimum dwell
of 0.8 to 1.2 s. In continuous recordings a flight of stairs often lasts under two seconds, and the
dwell absorbed real bouts into the walking around them (ADR-007).
"""

from __future__ import annotations

import numpy as np

from app.serving.predictor import N_CLASSES

#: Windows averaged around each window, itself included. Fixed before testing (ADR-007).
AVERAGING_WINDOW = 9
MAJORITY_VOTE_WINDOW = 5


def average_neighbours(probabilities: np.ndarray, window: int = AVERAGING_WINDOW) -> np.ndarray:
    """A centred moving average of per-window class probabilities, ``(windows, classes)``.

    The first and last windows are repeated outwards, so every average has ``window`` terms and
    each row still sums to what it did before.
    """
    if probabilities.ndim != 2:
        raise ValueError(f"expected (windows, classes), got shape {probabilities.shape}")
    if window % 2 == 0:
        raise ValueError(f"window must be odd to have a centre, got {window}")
    if probabilities.shape[0] == 0:
        return probabilities.copy()
    half = window // 2
    padded = np.pad(probabilities, ((half, half), (0, 0)), mode="edge")
    return np.lib.stride_tricks.sliding_window_view(padded, window, axis=0).mean(axis=-1)


def smooth_labels(probabilities: np.ndarray) -> np.ndarray:
    """D6 in full: the class index of every window after averaging and the vote."""
    return majority_vote_smooth(average_neighbours(probabilities).argmax(axis=1))


def majority_vote_smooth(
    label_indices: np.ndarray, window: int = MAJORITY_VOTE_WINDOW
) -> np.ndarray:
    """A centred sliding-window majority vote over per-window class indices (into ``CLASSES``).

    Ties are broken in favour of the window's own centre label when the centre label is among
    the tied modes, and by class index otherwise. Breaking every tie by class index alone would
    make the smoothed sequence depend on ``CLASSES``' arbitrary ordering rather than on what the
    window itself predicted; preferring the centre label when it is a legitimate tied winner
    keeps the vote from nudging a genuinely ambiguous window toward whichever class happens to
    sort first.
    """
    if label_indices.ndim != 1:
        raise ValueError(f"expected a 1-D array of class indices, got shape {label_indices.shape}")
    n = label_indices.shape[0]
    if n == 0:
        return label_indices.copy()

    half = window // 2
    smoothed = np.empty_like(label_indices)
    for i in range(n):
        start = max(0, i - half)
        end = min(n, i + half + 1)
        counts = np.bincount(label_indices[start:end], minlength=N_CLASSES)
        top = int(counts.max())
        tied = np.flatnonzero(counts == top)
        centre = label_indices[i]
        smoothed[i] = centre if centre in tied else int(tied[0])
    return smoothed
