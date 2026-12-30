"""Learning from a participant's own checked recordings (ADR-010)."""

from __future__ import annotations

import numpy as np
import pytest

from app.adapters.firestore_repo import COLLECTIONS
from app.config import get_settings
from app.domain.personal_model import RECORDINGS_NEEDED, PersonalModel, fit_personal_model
from app.routers import sessions as sessions_module
from app.serving.predictor import CLASSES
from tests.fakes import FakeDocumentStore
from tests.test_sessions import (
    CLINICIAN_A,
    FakeEnsemble,
    FakeObjectStore,
    _client_as,
    _give_active_calibration,
    _object,
    _register_participant,
    _reset,
    _session_csv,
)


@pytest.fixture(autouse=True)
def _fakes(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(sessions_module, "get_ensemble", lambda _artefact_dir: FakeEnsemble())
    yield
    _reset()


def _model(tasks: tuple[str, ...]) -> tuple[PersonalModel, np.ndarray, np.ndarray]:
    rng = np.random.default_rng(1)
    labels = np.array(tasks)[rng.integers(0, len(tasks), 300)]
    centres = rng.normal(0, 3, (len(CLASSES), 72))
    x = centres[[CLASSES.index(t) for t in labels]] + rng.normal(0, 1, (300, 72))
    return fit_personal_model("p", ["s"], x, labels), x, labels


def test_it_learns_the_movements_and_survives_storage():
    model, x, labels = _model(CLASSES)
    again = PersonalModel.from_document(model.to_document())
    voted = again.vote(np.full((300, 4), 0.25), x)
    assert (np.array(CLASSES)[voted.argmax(axis=1)] == labels).mean() > 0.99
    np.testing.assert_allclose(voted.sum(axis=1), 1.0)


def test_windows_the_reviewer_excluded_do_not_matter():
    _, x, labels = _model(CLASSES)
    noise = np.random.default_rng(2).normal(0, 50, (40, 72))
    clean = fit_personal_model("p", ["s"], x, labels)
    mixed = fit_personal_model(
        "p", ["s"], np.concatenate([x, noise]), np.concatenate([labels, np.full(40, "")])
    )
    np.testing.assert_allclose(mixed.weights, clean.weights)


def test_a_movement_it_never_saw_keeps_the_ensembles_probability():
    model, x, _ = _model(("DNS", "WAK"))
    ensemble = np.tile([0.1, 0.2, 0.4, 0.3], (300, 1))
    voted = model.vote(ensemble, x)
    np.testing.assert_allclose(voted[:, 1:3], ensemble[:, 1:3])
    np.testing.assert_allclose(voted.sum(axis=1), 1.0)
    assert np.abs(voted[:, 0] - 0.1).max() > 0.05


def test_a_model_from_another_window_length_is_not_used():
    document = _model(CLASSES)[0].to_document() | {"modelSamples": 480}
    assert PersonalModel.from_document(document) is None


class Clinic:
    """One participant, and the requests a reviewer makes."""

    def __init__(self) -> None:
        self.store, self.objects = FakeDocumentStore(), FakeObjectStore()
        self.client = _client_as(CLINICIAN_A, self.store, self.objects)
        self.new_participant()
        self.count = 0

    def new_participant(self) -> None:
        self.participant = _register_participant(self.store)
        _give_active_calibration(self.store, self.participant, ("WAK", "STDUP"))

    def segment(self, **body) -> dict:
        self.count += 1
        name = _object("session", self.participant, f"r{self.count}")
        self.objects.put(name, _session_csv(3000))
        created = self.client.post(
            "/v1/sessions", json={"participant_id": self.participant, "object_name": name}
        ).json()
        response = self.client.post(f"/v1/sessions/{created['id']}/segment", json=body)
        assert response.status_code == 200, response.text
        return response.json()

    def review(self, *, all_checked: bool = True, movements: int = 2) -> dict:
        result = self.segment()
        bouts = f"/v1/sessions/{result['session']['id']}/bouts"
        if movements == 2:
            halves = self.client.patch(
                f"{bouts}/{result['bouts'][0]['id']}", json={"op": "split", "at_window": 5}
            ).json()["bouts"]
            self.client.patch(f"{bouts}/{halves[1]['id']}", json={"op": "relabel", "task": "WAK"})
        approved = self.client.post(
            f"/v1/sessions/{result['session']['id']}/approve", json={"all_checked": all_checked}
        )
        assert approved.status_code == 200
        return approved.json()

    def models(self) -> list[dict]:
        return self.store.query(COLLECTIONS.PERSONAL_MODELS)


def test_it_votes_from_the_fifth_checked_recording_on_and_is_learned_once():
    clinic = Clinic()
    reviewed = []
    for _ in range(RECORDINGS_NEEDED):
        assert not clinic.models()
        reviewed.append(clinic.review()["id"])

    assert clinic.segment()["session"]["learned_from"] == RECORDINGS_NEEDED
    (model,) = clinic.models()
    assert model["sessionIds"] == reviewed
    assert set(model["tasks"]) == {"STDUP", "WAK"}

    clinic.review()
    assert clinic.segment()["session"]["learned_from"] == RECORDINGS_NEEDED
    assert clinic.models() == [model]
    learned = clinic.store.query(COLLECTIONS.AUDIT, action="personal_model.learn")
    assert [entry["targetId"] for entry in learned] == [clinic.participant]


def test_it_can_be_left_out_of_one_run_and_the_session_run_again():
    clinic = Clinic()
    for _ in range(RECORDINGS_NEEDED):
        clinic.review()
    session = clinic.segment()["session"]
    assert session["learned_from"] == RECORDINGS_NEEDED
    again = clinic.client.post(
        f"/v1/sessions/{session['id']}/segment", json={"use_checked": False}
    ).json()
    assert again["session"]["learned_from"] == 0


def test_the_setting_stops_it_for_everyone(monkeypatch: pytest.MonkeyPatch):
    clinic = Clinic()
    for _ in range(RECORDINGS_NEEDED):
        clinic.review()
    off = get_settings().model_copy(update={"learn_from_checked": False})
    monkeypatch.setattr(sessions_module, "get_settings", lambda: off)
    assert clinic.segment()["session"]["learned_from"] == 0
    assert not clinic.models()


@pytest.mark.parametrize("fifth", [{"all_checked": False}, {"movements": 1}])
def test_unchecked_recordings_and_single_movements_do_not_count(fifth: dict):
    clinic = Clinic()
    for _ in range(RECORDINGS_NEEDED - 1):
        clinic.review()
    clinic.review(**fifth)
    assert clinic.segment()["session"]["learned_from"] == 0


def test_a_missing_recording_does_not_count():
    clinic = Clinic()
    first = clinic.review()["id"]
    for _ in range(RECORDINGS_NEEDED - 1):
        clinic.review()
    del clinic.objects._objects[clinic.store.get(COLLECTIONS.SESSIONS, first)["sourceObject"]]
    assert clinic.segment()["session"]["learned_from"] == 0


def test_one_participants_recordings_never_help_another():
    clinic = Clinic()
    for _ in range(RECORDINGS_NEEDED):
        clinic.review()
    clinic.new_participant()
    assert clinic.segment()["session"]["learned_from"] == 0
