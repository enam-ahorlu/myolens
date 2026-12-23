"""Approval stays final, repeat runs do not duplicate bouts, and the review trace is served."""

from __future__ import annotations

import numpy as np
import pytest

from app.adapters.firestore_repo import COLLECTIONS
from app.domain.bouts import build_bouts
from app.domain.envelope_trace import MAX_POINTS, build_trace
from app.serving.predictor import CLASSES
from tests.fakes import FakeDocumentStore
from tests.test_sessions import (
    CLINICIAN_A,
    CLINICIAN_B,
    FakeObjectStore,
    _client_as,
    _fake_ensemble,  # noqa: F401  (autouse fixture)
    _give_active_calibration,
    _object,
    _register_participant,
    _reset,
    _session_csv,
)


@pytest.fixture
def segmented():
    store, objects = FakeDocumentStore(), FakeObjectStore()
    pid = _register_participant(store)
    _give_active_calibration(store, pid, calibrated_tasks=("WAK", "STDUP"))
    name = _object("session", pid, "one")
    objects.put(name, _session_csv())
    client = _client_as(CLINICIAN_A, store, objects)
    sid = client.post("/v1/sessions", json={"participant_id": pid, "object_name": name}).json()[
        "id"
    ]
    first = client.post(f"/v1/sessions/{sid}/segment").json()
    yield client, store, objects, sid, first
    _reset()


def test_an_approved_session_cannot_be_segmented_again(segmented):
    client, store, _objects, sid, first = segmented
    assert client.post(f"/v1/sessions/{sid}/approve").status_code == 200

    response = client.post(f"/v1/sessions/{sid}/segment")

    assert response.status_code == 423
    assert store.get(COLLECTIONS.SESSIONS, sid)["status"] == "approved"
    assert len(store.query(COLLECTIONS.BOUTS, sessionId=sid)) == len(first["bouts"])


def test_a_repeat_run_replaces_the_earlier_bouts_and_audits_them(segmented):
    client, store, _objects, sid, first = segmented
    second = client.post(f"/v1/sessions/{sid}/segment").json()

    stored = {d["id"] for d in store.query(COLLECTIONS.BOUTS, sessionId=sid)}
    assert stored == {b["id"] for b in second["bouts"]}
    runs = store.query(COLLECTIONS.AUDIT, targetId=sid, action="session.segment")
    replaced = [r for r in runs if r["before"]["bouts"]]
    assert {b["id"] for b in replaced[0]["before"]["bouts"]} == {b["id"] for b in first["bouts"]}


def test_a_failed_commit_leaves_the_bout_untouched(segmented, monkeypatch):
    client, store, _objects, sid, first = segmented
    bout = first["bouts"][0]
    before = store.get(COLLECTIONS.BOUTS, bout["id"])

    def fail(_writes):
        raise RuntimeError("database unavailable")

    monkeypatch.setattr(store, "commit", fail)
    with pytest.raises(RuntimeError):
        client.patch(
            f"/v1/sessions/{sid}/bouts/{bout['id']}",
            json={"op": "split", "at_window": bout["start_window"] + 1},
        )
    assert store.get(COLLECTIONS.BOUTS, bout["id"]) == before


def test_the_review_response_lists_only_calibrated_tasks(segmented):
    client, _store, _objects, sid, first = segmented
    assert set(first["calibrated_tasks"]) == {"WAK", "STDUP"}
    assert set(client.get(f"/v1/sessions/{sid}").json()["calibrated_tasks"]) == {"WAK", "STDUP"}


def test_the_envelope_is_served_and_rebuilt_identically_for_older_sessions(segmented):
    client, store, objects, sid, _first = segmented
    served = client.get(f"/v1/sessions/{sid}/envelope")
    assert served.status_code == 200
    assert len(served.json()["channels"]) == 9

    store.delete(COLLECTIONS.ENVELOPES, sid)  # as if segmented before the trace existed
    assert client.get(f"/v1/sessions/{sid}/envelope").json() == served.json()

    other = _client_as(CLINICIAN_B, store, objects)
    assert other.get(f"/v1/sessions/{sid}/envelope").status_code == 404


def test_the_trace_is_bounded_keeps_peaks_and_marks_dead_channels():
    envelope = np.zeros((100_000, 9))
    envelope[54_321, 0] = 2.0
    peak = np.ones(9)
    peak[8] = 0.0
    channels = list(build_trace(envelope, peak)["channels"].values())
    assert len(channels[0]) <= MAX_POINTS
    assert max(channels[0]) == 200.0
    assert channels[8] is None


@pytest.mark.parametrize(("task", "flagged"), [("STDUP", False), ("WAK", True)])
def test_the_stair_descent_or_walking_flag_needs_a_bout_of_one_of_them(task: str, flagged: bool):
    row = np.full(len(CLASSES), 0.02)
    row[CLASSES.index("DNS")] = 0.45 if task == "WAK" else 0.02
    row[CLASSES.index(task)] = 0.51 if task == "WAK" else 0.94
    bouts = build_bouts(
        "s",
        np.full(10, CLASSES.index(task)),
        np.tile(row, (10, 1)),
        dns_wak_margin=0.15,
        low_confidence_threshold=0.5,
    )
    assert ("dns_wak_margin" in bouts[0].flag_reasons) is flagged
