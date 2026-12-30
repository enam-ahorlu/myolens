"""From a parsed session to per-window class probabilities.

Both model inputs are cut from overlapping windows. Holding every window of a ten-minute session at
once, several times over, took most of the container's memory, so only the session-wide statistics
are computed over the whole recording and the models then see a slice at a time.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from app.domain.features import extract_freq72
from app.domain.normalisation import (
    ReferenceStatistics,
    blend,
    envelope_moments,
    feature_moments,
)
from app.domain.personal_model import PersonalModel
from app.domain.signal import bandpass_filter, linear_envelope
from app.domain.windowing import ModelWindows
from app.serving.onnx_predictor import EnsemblePredictor
from app.serving.predictor import N_CLASSES, N_FEATURES, Prediction

#: Windows held in memory at a time. About 18 MB per copy.
SLICE_WINDOWS = 256


@dataclass(frozen=True)
class SessionPrediction:
    prediction: Prediction
    envelope: np.ndarray  # (n_samples, 9), before normalisation


def windowed_features(filtered: np.ndarray) -> np.ndarray:
    windows = ModelWindows(filtered)
    features = np.empty((len(windows), N_FEATURES))
    for start in range(0, len(windows), SLICE_WINDOWS):
        part = slice(start, start + SLICE_WINDOWS)
        features[part] = extract_freq72(windows[part])
    return features


def reference_statistics(blocks: list[np.ndarray]) -> ReferenceStatistics:
    """Statistics of a calibration capture. Each block is filtered on its own, as at capture."""
    features, envelopes = [], []
    for signal in blocks:
        filtered = bandpass_filter(signal)
        features.append(windowed_features(filtered))
        envelopes.append(ModelWindows(linear_envelope(filtered), average=2))
    return ReferenceStatistics(
        feature_moments(np.concatenate(features)), envelope_moments(envelopes)
    )


def scaled_features(signal: np.ndarray) -> np.ndarray:
    """A recording's features, scaled by its own statistics. What a personal model learns from."""
    features = windowed_features(bandpass_filter(signal))
    own = feature_moments(features)
    return (features - own.mean) / own.scale


def predict_session(
    signal: np.ndarray,
    ensemble: EnsemblePredictor,
    reference: ReferenceStatistics | None = None,
    personal: PersonalModel | None = None,
) -> SessionPrediction:
    """Classify every window of a session.

    With no ``reference`` the session is standardised by its own statistics (ADR-003). With one,
    by an equal blend of the two (ADR-006), which is off by default. A ``personal`` model joins as
    an equal third vote (ADR-010).
    """
    # D4: the whole continuous recording is filtered once, never per window.
    filtered = bandpass_filter(signal)
    envelope = linear_envelope(filtered)
    features = windowed_features(filtered)
    windows = ModelWindows(envelope, average=2)
    if len(windows) == 0:
        raise ValueError("the recording is shorter than the 500 ms the models need")

    own_stats = feature_stats = feature_moments(features)
    envelope_stats = envelope_moments([windows])
    if reference is not None:
        feature_stats = blend(feature_stats, reference.features)
        envelope_stats = blend(envelope_stats, reference.envelope)

    probabilities = np.empty((len(windows), N_CLASSES))
    for start in range(0, len(windows), SLICE_WINDOWS):
        part = slice(start, start + SLICE_WINDOWS)
        scaled = (windows[part] - envelope_stats.mean) / envelope_stats.scale
        last = ensemble.predict(
            (features[part] - feature_stats.mean) / feature_stats.scale,
            # The network takes channel-major windows, (n_windows, 9, 480).
            np.ascontiguousarray(scaled.transpose(0, 2, 1)),
        )
        probabilities[part] = last.probabilities

    if personal is not None:
        probabilities = personal.vote(probabilities, (features - own_stats.mean) / own_stats.scale)

    return SessionPrediction(
        Prediction(probabilities, last.model_version, last.model_hash), envelope
    )
