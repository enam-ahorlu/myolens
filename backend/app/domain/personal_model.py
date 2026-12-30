"""A small model of one participant, learned from their own checked recordings (ADR-010).

Multinomial logistic regression on the Freq-72 features, each recording scaled by its own
statistics. It joins the SVM and the network as an equal third vote.

Fitted with SciPy so that scikit-learn, a training dependency, stays out of the serving image. The
objective is the one scikit-learn minimises, which is what the tests of the method used.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

import numpy as np
from scipy.optimize import minimize
from scipy.special import log_softmax, softmax

from app.domain.bouts import Bout
from app.domain.windowing import MODEL_SAMPLES
from app.serving.predictor import CLASSES

#: Checked recordings needed before anything is learned, and the number learned from. As tested.
RECORDINGS_NEEDED = 5

#: Inverse penalty strength. The library default, and the value that was tested. Never tuned.
C = 1.0


@dataclass(frozen=True)
class PersonalModel:
    participant_id: str
    session_ids: tuple[str, ...]  # what it was learned from
    tasks: tuple[str, ...]  # in ``CLASSES`` order
    weights: np.ndarray  # (n_tasks, 72)
    intercepts: np.ndarray  # (n_tasks,)

    def vote(self, ensemble: np.ndarray, scaled: np.ndarray) -> np.ndarray:
        """Average this model with the ensemble, which is already the mean of two members.

        ``scaled`` holds the session's features, scaled by that session's own statistics. A
        movement this model never saw keeps the ensemble's probability, and the model divides only
        what is left. Otherwise it would vote against every movement missing from its recordings.
        """
        seen = [CLASSES.index(task) for task in self.tasks]
        own = ensemble.copy()
        own[:, seen] = softmax(scaled @ self.weights.T + self.intercepts, axis=1) * ensemble[
            :, seen
        ].sum(axis=1, keepdims=True)
        return (2.0 * ensemble + own) / 3.0

    def to_document(self) -> dict[str, Any]:
        return {
            "participantId": self.participant_id,
            "sessionIds": list(self.session_ids),
            "modelSamples": MODEL_SAMPLES,
            "tasks": list(self.tasks),
            "weights": self.weights.ravel().tolist(),  # Firestore refuses nested arrays
            "intercepts": self.intercepts.tolist(),
        }

    @staticmethod
    def from_document(doc: dict[str, Any] | None) -> PersonalModel | None:
        """``None`` without a document, or with one learned from another window length."""
        if not doc or doc["modelSamples"] != MODEL_SAMPLES:
            return None
        return PersonalModel(
            participant_id=doc["participantId"],
            session_ids=tuple(doc["sessionIds"]),
            tasks=tuple(doc["tasks"]),
            weights=np.array(doc["weights"]).reshape(len(doc["tasks"]), -1),
            intercepts=np.array(doc["intercepts"]),
        )


def approved_labels(bouts: Sequence[Bout], window_count: int) -> np.ndarray:
    """The approved movement of every window. Empty where the reviewer excluded the bout."""
    labels = np.full(window_count, "", dtype="<U8")
    for bout in bouts:
        if not bout.excluded:
            labels[bout.start_window : bout.end_window] = bout.task
    return labels


def fit_personal_model(
    participant_id: str,
    session_ids: Sequence[str],
    scaled: np.ndarray,
    labels: np.ndarray,
) -> PersonalModel:
    """Fit on every labelled window. Movements count equally however many windows each has."""
    used = labels != ""
    x, labels = scaled[used], labels[used]
    tasks = tuple(task for task in CLASSES if task in labels)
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
    return PersonalModel(participant_id, tuple(session_ids), tasks, fitted[:, :-1], fitted[:, -1])
