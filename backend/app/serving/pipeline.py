"""From a parsed session to per-window class probabilities.

Both model inputs are cut from overlapping windows. Holding every window of a ten-minute session at
once, several times over, took most of the container's memory, so only the session-wide statistics
are computed over the whole recording and the models then see a slice at a time.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from app.domain.calibration_capture import TaskBlock
from app.domain.features import extract_freq72
from app.domain.normalisation import (
    ReferenceStatistics,
    blend,
    envelope_moments,
    feature_moments,
    zscore_envelopes,
    zscore_features,
)
from app.domain.personal_model import PersonalModel
from app.domain.signal import bandpass_filter, linear_envelope
from app.domain.windowing import MODEL_SAMPLES, ModelWindows
from app.serving.onnx_predictor import EnsemblePredictor
from app.serving.predictor import CLASSES, N_CLASSES, N_FEATURES, Prediction

#: Windows held in memory at a time. About 18 MB per copy.
SLICE_WINDOWS = 256

#: Windows of each movement that ``calibration_agreement`` looks at, as in the test behind it.
AGREEMENT_WINDOWS = 40


@dataclass(frozen=True)
class SessionPrediction:
    prediction: Prediction
    envelope: np.ndarray  # (n_samples, 9), before normalisation
    features: np.ndarray  # (n_windows, 72), scaled by the session's own statistics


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

    own_scaled = (features - own_stats.mean) / own_stats.scale
    if personal is not None:
        probabilities = personal.vote(probabilities, own_scaled)

    return SessionPrediction(
        Prediction(probabilities, last.model_version, last.model_hash), envelope, own_scaled
    )


def calibration_agreement(blocks: list[TaskBlock], ensemble: EnsemblePredictor) -> float:
    """How often the models name the movement the participant was asked for, from 0 to 1.

    The first ``AGREEMENT_WINDOWS`` windows of each movement are scaled together and classified
    without any clean-up. The share named correctly is averaged over the movements, so a long
    stretch of one counts no more than a short one of another.
    """
    taken = dict.fromkeys(CLASSES, 0)
    features, envelopes, labels = [], [], []
    for block in blocks:
        wanted = AGREEMENT_WINDOWS - taken.get(block.task, AGREEMENT_WINDOWS)
        if wanted <= 0 or len(block.signal) < MODEL_SAMPLES:
            continue
        filtered = bandpass_filter(block.signal)
        cut = ModelWindows(filtered)[:wanted]
        features.append(extract_freq72(cut))
        envelopes.append(ModelWindows(linear_envelope(filtered), average=2)[:wanted])
        labels += [CLASSES.index(block.task)] * len(cut)
        taken[block.task] += len(cut)
    if not labels:
        raise ValueError("no block of the calibration is long enough for the models")

    named = ensemble.predict(
        zscore_features(np.concatenate(features)),
        zscore_envelopes(np.concatenate(envelopes).transpose(0, 2, 1)),
    ).probabilities.argmax(axis=1)
    truth = np.array(labels)
    return float(np.mean([(named[truth == c] == c).mean() for c in np.unique(truth)]))
