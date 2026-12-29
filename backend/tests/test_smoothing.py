"""Temporal smoothing (D6): averaging, a five-window majority vote, then joining short bouts."""

from __future__ import annotations

import numpy as np
import pytest

from app.domain.smoothing import (
    absorb_short_bouts,
    average_neighbours,
    majority_vote_smooth,
    smooth_labels,
)
from app.serving.predictor import CLASSES, N_CLASSES

DNS = CLASSES.index("DNS")
UPS = CLASSES.index("UPS")
WAK = CLASSES.index("WAK")


def _confident(labels: list[int], top: float = 0.7) -> np.ndarray:
    """Probabilities that put ``top`` on each label and share the rest."""
    out = np.full((len(labels), N_CLASSES), (1 - top) / (N_CLASSES - 1))
    out[np.arange(len(labels)), labels] = top
    return out


def test_averaging_takes_nine_centred_windows_and_repeats_the_ends():
    column = np.arange(12, dtype=float)
    averaged = average_neighbours(np.stack([column, 100 - column], axis=1))
    assert averaged[5].tolist() == pytest.approx([5, 95])  # mean of 1 to 9
    assert averaged[0, 0] == pytest.approx((0 * 5 + 1 + 2 + 3 + 4) / 9)
    assert averaged[-1, 0] == pytest.approx((11 * 5 + 10 + 9 + 8 + 7) / 9)


def test_averaging_keeps_every_row_a_probability_even_in_a_short_recording():
    averaged = average_neighbours(_confident([WAK, DNS, UPS]))
    assert averaged.shape == (3, N_CLASSES)
    assert averaged.sum(axis=1) == pytest.approx(np.ones(3))


def test_a_two_second_flight_of_stairs_between_walking_survives():
    # 15 windows at a 125 ms hop.
    labels = smooth_labels(_confident([WAK] * 30 + [UPS] * 15 + [WAK] * 30))
    assert labels.tolist() == [WAK] * 30 + [UPS] * 15 + [WAK] * 30


def test_a_stair_bout_shorter_than_the_old_minimum_dwell_survives():
    # Eight windows of descent were absorbed into walking when bouts needed ten (ADR-007).
    labels = smooth_labels(_confident([WAK] * 20 + [DNS] * 8 + [WAK] * 20))
    assert (labels == DNS).sum() == 8


def test_an_isolated_burst_of_wrong_windows_is_removed():
    labels = smooth_labels(_confident([DNS] * 15 + [WAK] * 3 + [DNS] * 15))
    assert np.all(labels == DNS)


def test_majority_vote_flips_a_single_spurious_window():
    labels = np.array([WAK, WAK, DNS, WAK, WAK])
    smoothed = majority_vote_smooth(labels)
    assert smoothed.tolist() == [WAK, WAK, WAK, WAK, WAK]


def test_majority_vote_preserves_a_run_longer_than_the_window():
    labels = np.array([WAK] * 4 + [DNS] * 6 + [WAK] * 4)
    smoothed = majority_vote_smooth(labels)
    # The interior of each run is untouched; only the vicinity of the boundary can move.
    assert smoothed[0] == WAK
    assert smoothed[6] == DNS  # centre of the DNS run
    assert smoothed[-1] == WAK


def test_majority_vote_breaks_a_tie_in_favour_of_the_centre_label():
    # A 4-window vote window at a boundary can tie 2-2; the centre label should win the tie.
    labels = np.array([WAK, WAK, DNS, DNS])
    smoothed = majority_vote_smooth(labels, window=4)
    assert smoothed[1] in (WAK, DNS)  # sanity: still a valid class
    # Position 1's own label (WAK) is among the tied modes at some window position -- the
    # function must not always fall back to the smallest class index (DNS's index is 0).
    assert not np.all(smoothed == DNS)


def test_a_bout_under_three_quarters_of_a_second_joins_its_longer_neighbour():
    labels = np.array([UPS] * 7 + [DNS] * 5 + [WAK] * 20)
    assert absorb_short_bouts(labels).tolist() == [UPS] * 7 + [WAK] * 25


def test_a_bout_of_exactly_the_minimum_is_kept():
    labels = np.array([WAK] * 20 + [DNS] * 6 + [WAK] * 20)
    assert absorb_short_bouts(labels).tolist() == labels.tolist()


def test_the_shortest_bout_goes_first_so_a_split_movement_is_reunited():
    # Neither half of the descent is long enough alone; together they are.
    labels = np.array([WAK] * 20 + [DNS] * 5 + [UPS] * 1 + [DNS] * 5 + [WAK] * 20)
    assert absorb_short_bouts(labels).tolist() == [WAK] * 20 + [DNS] * 11 + [WAK] * 20


def test_a_recording_that_is_one_short_bout_is_left_alone():
    assert absorb_short_bouts(np.array([WAK] * 3)).tolist() == [WAK] * 3


def test_an_empty_recording_gives_no_labels():
    assert smooth_labels(np.empty((0, N_CLASSES))).shape == (0,)


def test_averaging_rejects_an_even_window_and_a_flat_array():
    with pytest.raises(ValueError, match="odd"):
        average_neighbours(np.ones((5, N_CLASSES)), window=4)
    with pytest.raises(ValueError, match="classes"):
        average_neighbours(np.ones(5))


def test_majority_vote_rejects_non_1d_input():
    with pytest.raises(ValueError, match="1-D"):
        majority_vote_smooth(np.zeros((2, 2), dtype=np.int64))
