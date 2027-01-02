"""The sliced pipeline must give what whole-array processing gave, and the blend what ADR-006 says."""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest

from app.adapters.firestore_repo import COLLECTIONS
from app.config import Normalisation, get_settings
from app.domain.calibration_capture import TaskBlock, parse_calibration_csv
from app.domain.features import extract_freq72
from app.domain.normalisation import (
    ReferenceStatistics,
    blend,
    envelope_moments,
    feature_moments,
    zscore_envelopes,
    zscore_features,
)
from app.domain.session_capture import parse_session_csv
from app.domain.signal import bandpass_filter, linear_envelope
from app.domain.windowing import MODEL_SAMPLES, ModelWindows
from app.routers import sessions as sessions_module
from app.serving.onnx_predictor import load_ensemble
from app.serving.pipeline import (
    AGREEMENT_WINDOWS,
    SLICE_WINDOWS,
    calibration_agreement,
    predict_session,
    reference_statistics,
)
from app.serving.predictor import CLASSES
from tests.test_session_integrity import segmented  # noqa: F401  (fixture)
from tests.test_sessions import _fake_ensemble  # noqa: F401  (autouse fixture)

ARTEFACTS = Path(__file__).resolve().parent.parent / "artifacts"
RNG = np.random.default_rng(11)


@pytest.mark.skipif(
    not (ARTEFACTS / "svm_freq72.onnx").exists(), reason="ONNX artefacts not present"
)
def test_slicing_does_not_change_the_result():
    demo = parse_session_csv((ARTEFACTS / "demo/demo_Sub13_session.csv.gz").read_bytes())
    signal = np.concatenate([demo, demo])  # long enough to need more than one slice
    ensemble = load_ensemble(ARTEFACTS)

    filtered = bandpass_filter(signal)
    features = extract_freq72(ModelWindows(filtered)[:])
    envelopes = ModelWindows(linear_envelope(filtered), average=2)[:].transpose(0, 2, 1)
    assert len(features) > SLICE_WINDOWS
    whole = ensemble.predict(zscore_features(features), zscore_envelopes(envelopes))

    sliced = predict_session(signal, ensemble).prediction
    np.testing.assert_allclose(sliced.probabilities, whole.probabilities, atol=1e-6)
    assert sliced.model_hash == whole.model_hash


def test_a_blend_is_the_pooled_statistics_of_two_equal_recordings():
    a, b = RNG.normal(0, 1, (500, 72)), RNG.normal(3, 2, (500, 72))
    mixed, pooled = blend(feature_moments(a), feature_moments(b)), np.concatenate([a, b])
    np.testing.assert_allclose(mixed.mean, pooled.mean(axis=0))
    np.testing.assert_allclose(mixed.variance, pooled.var(axis=0))


def test_a_longer_recording_does_not_outweigh_the_other():
    a, b = RNG.normal(0, 1, (400, 72)), RNG.normal(3, 2, (50, 72))
    repeated = blend(feature_moments(np.tile(a, (4, 1))), feature_moments(b))
    np.testing.assert_allclose(repeated.mean, blend(feature_moments(a), feature_moments(b)).mean)


def test_envelope_moments_match_the_whole_array():
    windows = RNG.normal(2, 3, (1300, 480, 9))
    moments = envelope_moments([windows[:700], windows[700:]])
    np.testing.assert_allclose(moments.mean, windows.mean(axis=(0, 1)))
    np.testing.assert_allclose(moments.variance, windows.var(axis=(0, 1)))


def test_statistics_survive_storage():
    stats = reference_statistics([RNG.normal(size=(3000, 9))])
    restored = ReferenceStatistics.from_document(stats.to_document())
    np.testing.assert_array_equal(restored.features.mean, stats.features.mean)
    np.testing.assert_array_equal(restored.envelope.variance, stats.envelope.variance)


def test_statistics_from_another_window_length_are_not_reused():
    """Those stored before ADR-009 came from 250 ms windows. The caller then recomputes them."""
    document = reference_statistics([RNG.normal(size=(3000, 9))]).to_document()
    assert document.pop("modelSamples") == MODEL_SAMPLES
    assert ReferenceStatistics.from_document(document) is None
    assert ReferenceStatistics.from_document(None) is None


def test_the_labels_are_limited_to_the_movements_performed(segmented):  # noqa: F811
    client, store, _objects, sid, _first = segmented
    body = client.post(f"/v1/sessions/{sid}/segment", json={"performed_tasks": ["STDUP"]}).json()
    assert {b["task"] for b in body["bouts"]} == {"STDUP"}
    assert body["session"]["performed_tasks"] == ["STDUP"]
    # A reviewer may still relabel to anything calibrated: the declaration can be wrong.
    assert set(body["calibrated_tasks"]) == {"WAK", "STDUP"}
    assert store.get(COLLECTIONS.SESSIONS, sid)["performedTasks"] == ["STDUP"]


def test_declaring_only_uncalibrated_movements_is_refused(segmented):  # noqa: F811
    client, _store, _objects, sid, _first = segmented
    response = client.post(f"/v1/sessions/{sid}/segment", json={"performed_tasks": ["UPS"]})
    assert response.status_code == 422


def test_blending_is_off_by_default_and_uses_the_calibration_when_on(segmented, monkeypatch):  # noqa: F811
    client, store, _objects, sid, _first = segmented
    assert get_settings().normalisation is Normalisation.SESSION
    assert store.get(COLLECTIONS.SESSIONS, sid)["normalisation"] == "session"

    blended = get_settings().model_copy(update={"normalisation": Normalisation.BLEND})
    monkeypatch.setattr(sessions_module, "get_settings", lambda: blended)
    assert client.post(f"/v1/sessions/{sid}/segment").status_code == 200
    # This calibration has no stored statistics and its recording is gone, so there is no blend.
    assert store.get(COLLECTIONS.SESSIONS, sid)["normalisation"] == "session"

    # With the recording there, the statistics come from it.
    used = []
    stats = reference_statistics([RNG.normal(size=(3000, 9))])
    monkeypatch.setattr(sessions_module, "parse_calibration_csv", lambda _raw, _format=None: [])
    monkeypatch.setattr(
        sessions_module, "reference_statistics", lambda _blocks: used.append(1) or stats
    )
    _objects.put("calibration/x.csv", b"")
    assert client.post(f"/v1/sessions/{sid}/segment").status_code == 200
    assert used == [1]
    assert store.get(COLLECTIONS.SESSIONS, sid)["normalisation"] == "blend"


class _AlwaysNames:
    """Stands in for the models: calls every window the same movement, and counts them."""

    def __init__(self, task: str) -> None:
        self.task, self.seen = task, 0

    def predict(self, features, envelopes):
        assert features.shape[1:] == (72,) and envelopes.shape[1:] == (9, 480)
        self.seen = len(features)
        probabilities = np.zeros((len(features), 4))
        probabilities[:, CLASSES.index(self.task)] = 1.0
        return SimpleNamespace(probabilities=probabilities)


def test_agreement_counts_every_movement_alike_however_long():
    long, short = RNG.normal(size=(240 * 100, 9)), RNG.normal(size=(240 * 25, 9))
    too_short = TaskBlock("DNS", RNG.normal(size=(MODEL_SAMPLES - 1, 9)))
    blocks = [TaskBlock("WAK", long), too_short, TaskBlock("UPS", short), TaskBlock("rest", long)]
    models = _AlwaysNames("WAK")
    assert calibration_agreement(blocks, models) == 0.5
    assert models.seen == AGREEMENT_WINDOWS + 24


@pytest.mark.skipif(
    not (ARTEFACTS / "svm_freq72.onnx").exists(), reason="ONNX artefacts not present"
)
def test_the_real_models_agree_with_the_demo_calibration_until_its_channels_are_mixed_up():
    demo = next((ARTEFACTS / "demo").glob("*calibration.csv.gz")).read_bytes()
    blocks, ensemble = parse_calibration_csv(demo), load_ensemble(ARTEFACTS)
    mixed = [TaskBlock(b.task, b.signal[:, ::-1].copy()) for b in blocks]
    assert calibration_agreement(blocks, ensemble) > 0.8
    assert calibration_agreement(mixed, ensemble) < 0.6
