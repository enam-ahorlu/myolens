"""A small model of one participant, fitted to their own labelled calibration (ADR-007).

Multinomial logistic regression on the Freq-72 features, scaled by the calibration's own
statistics. It joins the ensemble's soft vote as a third equal member. Because it is scaled by the
calibration, its answer for a window does not depend on what else the session contains.

Fitted with SciPy so that scikit-learn, a training dependency, stays out of the serving image. The
objective is the one scikit-learn minimises, which is what the thesis-data test used.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
from scipy.optimize import minimize
from scipy.special import log_softmax, softmax

from app.domain.normalisation import Moments, feature_moments
from app.serving.predictor import CLASSES, N_CLASSES

#: Inverse penalty strength. The library default, and the value that was tested. Never tuned.
C = 1.0


@dataclass(frozen=True)
class PersonalModel:
    tasks: tuple[str, ...]  # in ``CLASSES`` order
    scaling: Moments  # 72 columns
    weights: np.ndarray  # (n_tasks, 72)
    intercepts: np.ndarray  # (n_tasks,)

    def predict(self, features: np.ndarray) -> np.ndarray:
        """Probabilities in ``CLASSES`` order for raw features. Zero for tasks it never saw."""
        scaled = (features - self.scaling.mean) / self.scaling.scale
        probabilities = np.zeros((features.shape[0], N_CLASSES))
        columns = [CLASSES.index(task) for task in self.tasks]
        probabilities[:, columns] = softmax(scaled @ self.weights.T + self.intercepts, axis=1)
        return probabilities

    def to_document(self) -> dict[str, Any]:
        return {
            "tasks": list(self.tasks),
            "featureMean": self.scaling.mean.tolist(),
            "featureVariance": self.scaling.variance.tolist(),
            "weights": self.weights.ravel().tolist(),  # Firestore refuses nested arrays
            "intercepts": self.intercepts.tolist(),
        }

    @staticmethod
    def from_document(doc: dict[str, Any]) -> PersonalModel:
        tasks = tuple(doc["tasks"])
        return PersonalModel(
            tasks=tasks,
            scaling=Moments(np.array(doc["featureMean"]), np.array(doc["featureVariance"])),
            weights=np.array(doc["weights"]).reshape(len(tasks), -1),
            intercepts=np.array(doc["intercepts"]),
        )


def fit_personal_model(
    features: np.ndarray, labels: np.ndarray, calibrated: tuple[str, ...]
) -> PersonalModel | None:
    """Fit on the windows of the calibrated tasks, or ``None`` with fewer than two of them.

    Tasks count equally however many windows each has. The test had 25 of each; a real capture
    rarely balances.
    """
    tasks = tuple(task for task in CLASSES if task in calibrated)
    if len(tasks) < 2:
        return None

    used = np.isin(labels, tasks)
    features, labels = features[used], labels[used]
    scaling = feature_moments(features)
    x = (features - scaling.mean) / scaling.scale
    target = labels[:, None] == np.array(tasks)
    sample_weight = (target * (len(x) / (len(tasks) * target.sum(axis=0)))).sum(axis=1)

    n_features = x.shape[1]

    def objective(flat: np.ndarray) -> tuple[float, np.ndarray]:
        parameters = flat.reshape(len(tasks), n_features + 1)
        weights, intercepts = parameters[:, :-1], parameters[:, -1]
        log_p = log_softmax(x @ weights.T + intercepts, axis=1)
        loss = -C * float(sample_weight @ log_p[target]) + 0.5 * float(np.square(weights).sum())
        error = C * sample_weight[:, None] * (np.exp(log_p) - target)
        gradient = np.column_stack([error.T @ x + weights, error.sum(axis=0)])
        return loss, gradient.ravel()

    fitted = minimize(
        objective,
        np.zeros(len(tasks) * (n_features + 1)),
        jac=True,
        method="L-BFGS-B",
        options={"maxiter": 5000, "maxfun": 10000, "gtol": 1e-6, "ftol": 1e-14},
    ).x.reshape(len(tasks), n_features + 1)
    return PersonalModel(tasks, scaling, fitted[:, :-1], fitted[:, -1])
