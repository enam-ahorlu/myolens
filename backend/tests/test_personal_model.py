"""ADR-007: a model of one participant, fitted to their calibration, as a third vote."""

from __future__ import annotations

import numpy as np
import pytest

from app.adapters.firestore_repo import COLLECTIONS
from app.config import get_settings
from app.domain.personal_model import C, PersonalModel, fit_personal_model
from app.domain.signal import bandpass_filter
from app.routers import sessions as sessions_module
from app.serving.pipeline import predict_session, windowed_features
from app.serving.predictor import CLASSES
from tests.fakes import FakeDocumentStore
from tests.test_calibrations import (
    CLINICIAN_A,
    FakeObjectStore,
    _client_as,
    _neutral_ood,  # noqa: F401  (autouse fixture)
    _object,
    _register_participant,
    _reset,
    _synthetic_calibration_csv,
)
from tests.test_session_integrity import segmented  # noqa: F401  (fixture)
from tests.test_sessions import _fake_ensemble  # noqa: F401  (autouse fixture)


def _windows(counts: dict[str, int], seed: int = 5) -> tuple[np.ndarray, np.ndarray]:
    """Overlapping clusters, one per task, on features of very different sizes."""
    rng = np.random.default_rng(seed)
    centres = np.random.default_rng(0).normal(0, 0.6, (len(CLASSES), 72))
    sizes = np.logspace(-3, 3, 72)
    x = [rng.normal(centres[CLASSES.index(t)], 1.0, (n, 72)) * sizes for t, n in counts.items()]
    return np.concatenate(x), np.repeat(list(counts), list(counts.values()))


def test_the_fit_is_the_minimum_of_the_penalised_loss():
    """At the minimum the gradient is zero. Written out here independently of the fitting code."""
    x, labels = _windows({"DNS": 30, "UPS": 60, "WAK": 25})
    model = fit_personal_model(x, labels, ("DNS", "UPS", "WAK"))
    z = (x - x.mean(axis=0)) / x.std(axis=0)
    for k, task in enumerate(model.tasks):
        weight = np.array([len(x) / (3 * np.sum(labels == t)) for t in labels])
        error = weight * (model.predict(x)[:, CLASSES.index(task)] - (labels == task))
        np.testing.assert_allclose(C * error @ z + model.weights[k], 0.0, atol=1e-3)
        assert abs(error.sum()) < 1e-3


def test_it_recognises_new_windows_of_the_same_person():
    everything = dict.fromkeys(CLASSES, 25)
    model = fit_personal_model(*_windows(everything), CLASSES)
    x, labels = _windows(everything, seed=6)
    assert np.mean(np.array(CLASSES)[model.predict(x).argmax(axis=1)] == labels) > 0.9


def test_the_order_of_the_capture_does_not_matter():
    x, labels = _windows({"DNS": 25, "STDUP": 25, "WAK": 25})
    order = np.random.default_rng(1).permutation(len(x))
    first = fit_personal_model(x, labels, ("WAK", "DNS", "STDUP")).predict(x)
    second = fit_personal_model(x[order], labels[order], ("DNS", "STDUP", "WAK")).predict(x)
    np.testing.assert_allclose(first, second, atol=1e-4)


def test_a_task_that_is_not_calibrated_gets_no_vote():
    x, labels = _windows({"DNS": 25, "STDUP": 5, "WAK": 25})
    model = fit_personal_model(x, labels, ("DNS", "WAK"))
    probabilities = model.predict(x)
    assert model.tasks == ("DNS", "WAK")
    assert (probabilities[:, CLASSES.index("STDUP")] == 0).all()
    np.testing.assert_allclose(probabilities.sum(axis=1), 1.0)


@pytest.mark.parametrize("calibrated", [(), ("WAK",)])
def test_one_task_is_nothing_to_choose_between(calibrated):
    assert fit_personal_model(*_windows({"WAK": 40}), calibrated) is None


def test_it_survives_storage():
    x, labels = _windows({"DNS": 25, "UPS": 25, "WAK": 25})
    model = fit_personal_model(x, labels, ("DNS", "UPS", "WAK"))
    document = model.to_document()
    assert not any(isinstance(item, list) for value in document.values() for item in value)
    np.testing.assert_array_equal(
        PersonalModel.from_document(document).predict(x), model.predict(x)
    )


def test_it_votes_as_an_equal_third_member():
    signal = np.random.default_rng(3).normal(0, 50, (480 * 20, 9))
    ensemble = sessions_module.get_ensemble("unused")
    x, labels = _windows(dict.fromkeys(CLASSES, 25))
    model = fit_personal_model(x, labels, CLASSES)
    alone = predict_session(signal, ensemble).prediction.probabilities
    together = predict_session(signal, ensemble, personal=model).prediction.probabilities
    own = model.predict(windowed_features(bandpass_filter(signal)))
    np.testing.assert_allclose(together, (2 * alone + own) / 3)


def test_a_calibration_stores_the_model():
    store, objects = FakeDocumentStore(), FakeObjectStore()
    pid = _register_participant(store)
    name = _object("calibration", pid, "personal")
    objects.put(name, _synthetic_calibration_csv())
    created = _client_as(CLINICIAN_A, store, objects).post(
        "/v1/calibrations", json={"participant_id": pid, "object_name": name}
    )
    _reset()
    assert created.status_code == 201
    record = store.get(COLLECTIONS.CALIBRATIONS, created.json()["id"])
    assert record["personalModel"]["tasks"] == ["DNS", "STDUP"]


def test_it_is_off_by_default_and_votes_when_on(segmented, monkeypatch):  # noqa: F811
    client, store, objects, sid, _first = segmented
    assert get_settings().personal_model is False
    assert store.get(COLLECTIONS.SESSIONS, sid)["personalised"] is False

    # This calibration predates stored models, so the model is fitted from its recording.
    (calibration,) = store.query(COLLECTIONS.CALIBRATIONS, active=True)
    assert calibration.get("personalModel") is None
    recording = _synthetic_calibration_csv(sufficient_tasks=("WAK", "STDUP"))
    objects.put(calibration["sourceObject"], recording)
    voters = []
    monkeypatch.setattr(
        sessions_module,
        "predict_session",
        lambda *args: voters.append(args[3]) or predict_session(*args),
    )
    switched_on = get_settings().model_copy(update={"personal_model": True})
    monkeypatch.setattr(sessions_module, "get_settings", lambda: switched_on)

    assert client.post(f"/v1/sessions/{sid}/segment").status_code == 200
    assert voters[0].tasks == ("STDUP", "WAK")
    assert store.get(COLLECTIONS.SESSIONS, sid)["personalised"] is True
