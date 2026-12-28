"""Temporal smoothing of per-window predictions (D6, SRS §5.8.1, §5.13).

Three passes, in order: each window's probabilities are averaged with those of its neighbours
(nine windows, 1.25 s), a five-window majority vote runs over the resulting labels, and any bout
still shorter than 0.75 s joins the longer of its neighbours.

Until December 2026 there was no averaging, and the vote was followed by a per-class minimum dwell
of 0.8 to 1.2 s. In continuous recordings a flight of stairs often lasts under two seconds, and the
dwell absorbed real bouts into the walking around them (ADR-007).
"""

from __future__ import annotations

import itertools

import numpy as np

from app.serving.predictor import N_CLASSES

#: Windows averaged around each window, itself included. Fixed before testing (ADR-007).
AVERAGING_WINDOW = 9
MAJORITY_VOTE_WINDOW = 5
#: The shortest bout kept: 0.75 s at a 125 ms hop. Chosen on one dataset, tested on another.
MIN_BOUT_WINDOWS = 6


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
    """D6 in full: the class index of every window after all three passes."""
    voted = majority_vote_smooth(average_neighbours(probabilities).argmax(axis=1))
    return absorb_short_bouts(voted)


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


def absorb_short_bouts(label_indices: np.ndarray, minimum: int = MIN_BOUT_WINDOWS) -> np.ndarray:
    """Join every bout shorter than ``minimum`` windows to the longer of its two neighbours.

    The shortest bout goes first, and lengths are measured again after each join, so two halves of
    one movement split by a brief error are reunited before either is judged. Ties go to the earlier
    bout. A recording that is a single short bout is left alone.
    """
    labels = label_indices.copy()
    while True:
        runs = _run_lengths(labels)
        short = [r for r in runs if r[1] - r[0] < minimum]
        if not short or len(runs) == 1:
            return labels
        start, end, _ = min(short, key=lambda r: r[1] - r[0])
        beside = [r for r in runs if r[1] == start or r[0] == end]
        labels[start:end] = max(beside, key=lambda r: r[1] - r[0])[2]


def _run_lengths(labels: np.ndarray) -> list[tuple[int, int, int]]:
    """``[(start, end, class_index), ...]`` half-open run boundaries."""
    if labels.shape[0] == 0:
        return []
    change_points = np.flatnonzero(labels[1:] != labels[:-1]) + 1
    boundaries = [0, *change_points.tolist(), labels.shape[0]]
    return [(s, e, int(labels[s])) for s, e in itertools.pairwise(boundaries)]
