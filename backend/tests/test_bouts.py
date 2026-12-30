"""Bout construction and review flagging (D7, D8)."""

from __future__ import annotations

import numpy as np
import pytest

from app.domain.bouts import build_bouts
from app.serving.predictor import CLASSES

DNS = CLASSES.index("DNS")
WAK = CLASSES.index("WAK")
STDUP = CLASSES.index("STDUP")
UPS = CLASSES.index("UPS")
N = len(CLASSES)

REVIEW_LEAD = 0.28


def _confident_probs(label: int, n_windows: int, confidence: float = 0.9) -> np.ndarray:
    """``n_windows`` rows, each a clean one-hot-ish distribution favouring ``label``."""
    remainder = (1.0 - confidence) / (N - 1)
    row = np.full(N, remainder)
    row[label] = confidence
    return np.tile(row, (n_windows, 1))


def test_adjacent_same_label_windows_merge_into_one_bout():
    labels = np.array([WAK, WAK, WAK, DNS, DNS])
    probs = np.vstack([_confident_probs(WAK, 3), _confident_probs(DNS, 2)])

    bouts = build_bouts(
        "s1",
        labels,
        probs,
        review_lead=REVIEW_LEAD,
    )

    assert len(bouts) == 2
    assert bouts[0].task == "WAK"
    assert bouts[0].window_count == 3
    assert bouts[1].task == "DNS"
    assert bouts[1].window_count == 2


def test_bout_boundaries_advance_monotonically_in_time():
    # Windows overlap 50% (D4's window/step geometry), so a bout's end_ms (from its last
    # window's own end) legitimately overlaps the next bout's start_ms (from its first window's
    # own start) -- they are not expected to meet exactly. What must hold is that time advances.
    labels = np.array([WAK, WAK, DNS, DNS])
    probs = np.vstack([_confident_probs(WAK, 2), _confident_probs(DNS, 2)])

    bouts = build_bouts(
        "s1",
        labels,
        probs,
        review_lead=REVIEW_LEAD,
    )

    assert bouts[0].start_ms < bouts[0].end_ms
    assert bouts[1].start_ms < bouts[1].end_ms
    assert bouts[1].start_ms > bouts[0].start_ms


@pytest.mark.parametrize(
    ("task", "runner_up", "own", "other", "flagged"),
    [
        (DNS, WAK, 0.45, 0.40, True),  # the ensemble's commonest confusion
        (UPS, STDUP, 0.45, 0.40, True),  # any pair counts, not only that one
        (UPS, WAK, 0.62, 0.36, True),  # a high probability is not a clear lead
        (WAK, DNS, 0.55, 0.20, False),  # a modest probability can be a clear one
        (STDUP, DNS, 0.94, 0.02, False),
    ],
)
def test_a_bout_is_flagged_when_its_lead_over_the_runner_up_is_narrow(
    task: int, runner_up: int, own: float, other: float, flagged: bool
):
    row = np.full(N, (1 - own - other) / (N - 2))
    row[task], row[runner_up] = own, other

    bout = build_bouts("s1", np.full(8, task), np.tile(row, (8, 1)), review_lead=REVIEW_LEAD)[0]

    assert bout.flagged is flagged
    assert bout.flag_reasons == (("narrow_lead",) if flagged else ())


def test_the_lead_is_read_from_the_averaged_probabilities():
    # Two clear flights with one unsure window between them, inside one bout: averaging spreads the
    # doubt thinly, so the bout is not flagged for it.
    probs = _confident_probs(UPS, 19)
    probs[9] = _confident_probs(WAK, 1)[0]

    assert not build_bouts("s1", np.full(19, UPS), probs, review_lead=REVIEW_LEAD)[0].flagged


def test_empty_session_yields_no_bouts():
    bouts = build_bouts(
        "s1",
        np.array([], dtype=np.int64),
        np.empty((0, N)),
        review_lead=REVIEW_LEAD,
    )
    assert bouts == []


def test_mismatched_lengths_are_rejected():
    with pytest.raises(ValueError, match="different numbers of windows"):
        build_bouts(
            "s1",
            np.array([DNS, DNS]),
            _confident_probs(DNS, 3),
            review_lead=REVIEW_LEAD,
        )


def test_the_runner_up_is_named_unless_nothing_else_was_possible():
    close = np.tile(np.array([0.45, 0.10, 0.05, 0.40]), (8, 1))
    assert build_bouts("s1", np.full(8, DNS), close, review_lead=REVIEW_LEAD)[0].runner_up == "WAK"
    only = np.tile(np.array([1.0, 0.0, 0.0, 0.0]), (8, 1))
    assert build_bouts("s1", np.full(8, DNS), only, review_lead=REVIEW_LEAD)[0].runner_up is None
