"""Transductive, whole-session normalisation (ADR-003, MODEL_CARD.md §5).

Neither ONNX graph performs normalisation internally, and no fitted normaliser ships with
them — the thesis's headline 0.858 macro-F1, and MyoLens's 0.918, come from the *transductive*
regime, where every recording (including held-out ones) is standardised by its own statistics.
MyoLens reproduces that condition by computing statistics from the assessment session itself, over
the whole uploaded recording (ADR-003). ``MYOLENS_NORMALISATION=blend`` blends them equally with
those of the same participant's calibration (ADR-006). They are never shared between participants.

Ported verbatim from ``prepare_deployment_artifacts.py``'s ``per_subject_zscore_2d`` /
``per_subject_zscore_3d`` with the subject-grouping loop removed — at serving time there is
exactly one group, the session, so grouping by subject and grouping by "the whole array" are
the same operation.
"""

from __future__ import annotations

from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from typing import Any

import numpy as np

from app.domain.windowing import MODEL_SAMPLES, ModelWindows

_SD_FLOOR = 1e-8


def zscore_features(features: np.ndarray) -> np.ndarray:
    """Per feature column, over all of a session's windows. Population std (ddof=0);
    a column whose std falls below the floor is left unscaled (divided by 1.0) rather than
    exploding — see the SVM path in MODEL_CARD.md §5."""
    if features.ndim != 2:
        raise ValueError(f"expected (n_windows, n_features), got shape {features.shape}")
    mean = features.mean(axis=0, keepdims=True)
    std = features.std(axis=0, keepdims=True)
    std = np.where(std < _SD_FLOOR, 1.0, std)
    return (features - mean) / std


def zscore_envelopes(envelopes: np.ndarray) -> np.ndarray:
    """Per channel, pooled over a session's windows *and* time (axes 0 and 2) — the ResNet
    path in MODEL_CARD.md §5. Same population-std, same floor."""
    if envelopes.ndim != 3:
        raise ValueError(
            f"expected (n_windows, n_channels, n_samples), got shape {envelopes.shape}"
        )
    mean = envelopes.mean(axis=(0, 2), keepdims=True)
    std = envelopes.std(axis=(0, 2), keepdims=True)
    std = np.where(std < _SD_FLOOR, 1.0, std)
    return (envelopes - mean) / std


@dataclass(frozen=True)
class Moments:
    """Mean and variance per column, enough to standardise with or to blend."""

    mean: np.ndarray
    variance: np.ndarray

    @property
    def scale(self) -> np.ndarray:
        """Population standard deviation, with the same floor as the functions above."""
        std = np.sqrt(self.variance)
        return np.where(std < _SD_FLOOR, 1.0, std)


@dataclass(frozen=True)
class ReferenceStatistics:
    """What one recording contributes to normalisation: both model inputs' statistics."""

    features: Moments  # 72 columns
    envelope: Moments  # 9 channels

    def to_document(self) -> dict[str, Any]:
        return {
            "modelSamples": MODEL_SAMPLES,
            "featureMean": self.features.mean.tolist(),
            "featureVariance": self.features.variance.tolist(),
            "envelopeMean": self.envelope.mean.tolist(),
            "envelopeVariance": self.envelope.variance.tolist(),
        }

    @staticmethod
    def from_document(doc: dict[str, Any] | None) -> ReferenceStatistics | None:
        """``None`` without a document, or with one computed from another window length."""
        if not doc or doc.get("modelSamples") != MODEL_SAMPLES:
            return None
        return ReferenceStatistics(
            features=Moments(np.array(doc["featureMean"]), np.array(doc["featureVariance"])),
            envelope=Moments(np.array(doc["envelopeMean"]), np.array(doc["envelopeVariance"])),
        )


def feature_moments(features: np.ndarray) -> Moments:
    return Moments(features.mean(axis=0), features.var(axis=0))


def envelope_moments(windows: Sequence[np.ndarray | ModelWindows]) -> Moments:
    """Pooled over windows and time, for ``(n_windows, n_samples, n_channels)`` windows.

    Accumulated in slices because a whole-array variance would materialise every overlapping
    window at once, about 170 MB for a ten-minute session.
    """

    def slices() -> Iterator[np.ndarray]:
        for view in windows:
            for start in range(0, len(view), 256):
                yield view[start : start + 256]

    count = sum(part.shape[0] * part.shape[1] for part in slices())
    mean = sum(part.sum(axis=(0, 1)) for part in slices()) / count
    variance = sum(np.square(part - mean).sum(axis=(0, 1)) for part in slices()) / count
    return Moments(mean, variance)


def blend(first: Moments, second: Moments) -> Moments:
    """Statistics of an equal mixture of two recordings, whatever their lengths.

    The variance includes the distance between the two means, as pooling the samples would.
    """
    half_gap = (first.mean - second.mean) / 2.0
    return Moments(
        (first.mean + second.mean) / 2.0,
        (first.variance + second.variance) / 2.0 + half_gap**2,
    )
