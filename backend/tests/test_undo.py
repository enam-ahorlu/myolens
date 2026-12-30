"""Undo, restore and the checked mark: the parts of review that make a wrong click cheap."""

from __future__ import annotations

import pytest

from app.adapters.firestore_repo import COLLECTIONS
from app.routers import sessions as sessions_module
from tests.fakes import FakeDocumentStore
from tests.test_sessions import FakeEnsemble, FakeObjectStore, _reset, _segmented_session


@pytest.fixture
def review(monkeypatch: pytest.MonkeyPatch):
    # The real models label noise as they please, so the first bout's movement would depend on which
    # tests ran before. The stand-in gives one sit-to-stand bout every time.
    monkeypatch.setattr(sessions_module, "get_ensemble", lambda _artefact_dir: FakeEnsemble())
    store = FakeDocumentStore()
    client, session_id, segmentation = _segmented_session(store, FakeObjectStore())

    class Review:
        def __init__(self) -> None:
            self.client, self.store, self.url = client, store, f"/v1/sessions/{session_id}"
            self.first = segmentation["bouts"][0]

        def bouts(self) -> list[dict]:
            return client.get(self.url).json()["bouts"]

        def correct(self, bout_id: str, **body) -> dict:
            response = client.patch(f"{self.url}/bouts/{bout_id}", json=body)
            assert response.status_code == 200, response.text
            return response.json()

        def undo(self):
            return client.post(f"{self.url}/undo")

    yield Review()
    _reset()


def test_undo_takes_back_every_kind_of_correction_in_reverse_order(review):
    states = [review.bouts()]
    bout_id = review.first["id"]
    second = review.correct(bout_id, op="split", at_window=review.first["start_window"] + 1)[
        "bouts"
    ][1]["id"]
    states.append(review.bouts())
    review.correct(bout_id, op="merge", neighbor_bout_id=second)
    states.append(review.bouts())
    review.correct(bout_id, op="relabel", task="WAK")
    states.append(review.bouts())
    review.correct(bout_id, op="exclude", reason="artefact")
    states.append(review.bouts())
    review.correct(bout_id, op="restore")

    for op, state in zip(
        ["restore", "exclude", "relabel", "merge", "split"], reversed(states), strict=True
    ):
        assert review.client.get(review.url).json()["undo"]["op"] == op
        assert review.undo().status_code == 200
        assert review.bouts() == state

    assert review.client.get(review.url).json()["undo"] is None
    assert review.undo().status_code == 409


def test_undo_says_which_bouts_to_drop_and_is_audited(review):
    second = review.correct(
        review.first["id"], op="split", at_window=review.first["start_window"] + 1
    )["bouts"][1]["id"]
    body = review.undo().json()
    assert body["removed_bout_ids"] == [second]
    assert body["bouts"] == [review.first]
    entries = [e for e in review.store.query(COLLECTIONS.AUDIT) if e["action"] == "bout.undo"]
    assert len(entries) == 1
    assert len(entries[0]["before"]["bouts"]) == 2


def test_restore_brings_an_excluded_bout_back(review):
    review.correct(review.first["id"], op="exclude", reason="transition")
    restored = review.correct(review.first["id"], op="restore")["bouts"][0]
    assert (restored["excluded"], restored["exclusion_reason"]) == (False, None)


def test_checking_a_bout_is_kept_and_is_not_a_correction(review):
    body = review.correct(review.first["id"], op="check")
    assert body["undo"] is None
    assert body["bouts"][0]["corrected"] is False
    assert review.bouts()[0]["checked"] is True
    review.correct(review.first["id"], op="uncheck")
    assert review.bouts()[0]["checked"] is False


def test_relabelling_counts_as_checking_and_splitting_does_not(review):
    bout_id = review.first["id"]
    assert review.correct(bout_id, op="relabel", task="WAK")["bouts"][0]["checked"] is True
    halves = review.correct(bout_id, op="split", at_window=review.first["start_window"] + 1)[
        "bouts"
    ]
    assert [half["checked"] for half in halves] == [False, False]


def test_nothing_is_undone_after_approval(review):
    review.correct(review.first["id"], op="relabel", task="WAK")
    review.client.post(f"{review.url}/approve")
    assert review.undo().status_code == 423
    assert review.bouts()[0]["task"] == "WAK"


def test_segmenting_again_forgets_corrections_to_bouts_that_are_gone(review):
    review.correct(review.first["id"], op="relabel", task="WAK")
    again = review.client.post(f"{review.url}/segment").json()
    assert again["undo"] is None
    assert review.undo().status_code == 409


def test_another_clinician_cannot_undo(review):
    from app.auth import CurrentUser, get_current_user
    from app.main import app

    review.correct(review.first["id"], op="relabel", task="WAK")
    app.dependency_overrides[get_current_user] = lambda: CurrentUser(
        uid="someone-else", email="x@example.test", role="clinician"
    )
    assert review.undo().status_code in (403, 404)
