"""The model card (H1: "Should", reachable from every page footer).

Read-only and unauthenticated -- deliberately, and for the same reason as ``/v1/health``: it
carries no participant data, and a card that could not be checked without first signing in would
defeat the point of publishing provenance. It answers exactly what H1 asks for: version,
SHA-256, training protocol, both accuracy regimes labelled, held-out validation, montage,
failure modes, intended use.
"""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter
from pydantic import BaseModel

from app.config import Normalisation, PredictorMode, get_settings
from app.domain.model_card import get_manifest
from app.domain.montage import MONTAGE, MONTAGE_CONTRACT_VERSION
from app.serving.onnx_predictor import CLASSES, get_ensemble

router = APIRouter(tags=["operations"])

#: Not derivable from the manifest, which records only held-out figures. 0.918 is the soft-vote
#: ensemble on 500 ms windows under transductive per-subject normalisation, over 40 subjects left
#: out in groups of eight (ADR-011) -- the recipe this service serves. The thesis's figures used
#: 250 ms windows: 0.858 in the same regime, and 0.817 under causal normalisation, which MyoLens
#: does not use.
LOSO_TRANSDUCTIVE_MACRO_F1 = 0.918
LOSO_CAUSAL_MACRO_F1 = 0.817

#: ADR-006, off by default: 250 ms windows, statistics blended with the calibration.
#: The calibration windows are not scored; there, session statistics alone give 0.845.
LOSO_BLEND_MACRO_F1 = 0.849

#: The public statement, verbatim from SRS §2.2 -- "This statement ships in the product, on
#: every screen and in every export." The model card is one more place it ships.
INTENDED_USE_STATEMENT = (
    "MyoLens is a research and clinical-education tool for analysing multi-task surface "
    "electromyography recordings. It proposes a segmentation of a recording into movement "
    "tasks, which the operator reviews and corrects, and then reports task-conditioned muscle "
    "activation and co-activation metrics computed on the approved segmentation.\n\n"
    "MyoLens is not a medical device and is not intended for diagnosis, treatment, or clinical "
    "decision-making. Its classification models were developed on recordings from healthy "
    "adults in six public datasets and have not been validated on any clinical "
    "population. It is intended for able-bodied and mildly-impaired ambulatory adults, using "
    "the specified nine-channel unilateral lower-limb montage only.\n\n"
    "Amplitude metrics are normalised to the participant's own within-session calibration "
    "reference (%CAL) and are not maximum-voluntary-contraction normalised. Amplitude values "
    "are not comparable across sessions."
)


class AccuracyRegime(BaseModel):
    """A held-out figure for one predictor configuration. Indicative at n = 3 (SRS §6)."""

    predictor: PredictorMode
    label: str
    macro_f1: float
    balanced_acc: float
    n_windows: int


class LosoRegime(BaseModel):
    """A leave-one-subject-out figure, with the normalisation regime that produced it.

    This is what FR-09 means by "accuracy reported with its measurement regime named", and what
    H1 means by "both accuracy regimes labelled". The card previously carried only the held-out
    numbers, which are measured on three subjects and run *higher* than the LOSO figures -- so a
    reader saw 0.876 beside "the default" and had no way to reach the defensible 0.858 at n = 40.
    Reporting the optimistic number alone, without the protocol that makes it optimistic, is the
    exact failure NFR-04 exists to prevent.
    """

    regime: str
    label: str
    macro_f1: float
    n_subjects: int
    describes_this_system: bool


class HeldOutValidation(BaseModel):
    holdout_subjects: list[int]
    training_subjects_n: int
    n_windows: int
    seed: int


class TrainingProtocol(BaseModel):
    created_utc: str
    window_ms: int
    step_ms: int
    bandpass_hz: list[int]
    bandpass_order: int
    envelope_ms: int
    normalisation_mode: str


class ModelCardResponse(BaseModel):
    active_predictor: PredictorMode
    active_version: str
    active_sha256: str
    #: The headline figures, at n = 40. Listed first because they are the defensible ones.
    loso_accuracy: list[LosoRegime]
    accuracy_regimes: list[AccuracyRegime]
    held_out_validation: HeldOutValidation
    training_protocol: TrainingProtocol
    classes: list[str]
    montage_channels: list[str]
    montage_contract_version: str
    failure_modes: list[str]
    intended_use: str


def _missing_movement(settings) -> str:
    if settings.normalisation is Normalisation.BLEND:
        return (
            "Accuracy still falls when a session lacks a movement. Blending in the participant's "
            "calibration recovers 69% of the loss on average over 40 subjects, but a session with "
            "no sit to stand reaches only 0.71 macro-F1. Untick movements that were not performed "
            "before segmenting."
        )
    return (
        "A recording cut down to a few movements is read less well, because the signal is scaled "
        "by the session itself. Record the whole session, pauses included: then a missing "
        "movement cost nothing measurable in 42 people. Untick movements that were not performed "
        "before segmenting."
    )


def _failure_modes(manifest: dict, settings) -> list[str]:
    ood = manifest.get("ood_guard", {})
    p95 = ood.get("training_pool_self_distance", {}).get("p95")
    return [
        "Level walking (WAK), stair ascent (UPS) and stair descent (DNS) are the harder classes, "
        "at 0.89 to 0.90 F1 against 0.99 for sit to stand. Bouts "
        "without a clear lead are flagged for review rather than trusted outright.",
        f"Bouts whose movement leads the next most likely one by less than {settings.review_lead} "
        "in probability are surfaced first for review, before any metric is computed on them. In a "
        "test on other laboratories' sessions this caught 82% of the wrong bouts, so an unflagged "
        "bout can still be wrong.",
        "Segmentation is refused outright beyond the Mahalanobis out-of-distribution threshold "
        f"({settings.ood_threshold})"
        + (
            f", roughly the 95th percentile of the training pool's own self-distance ({p95:.1f})"
            if p95
            else ""
        )
        + " -- a recording unlike anything the model trained on is rejected, not guessed at.",
        "The models were developed on healthy adults only. All nine muscles come from one dataset "
        "(SIAT-LLMD, 37 people); five others add continuous sessions with four to six of them. "
        "They have not been validated on any clinical or impaired-gait population.",
        "Walking is recognised less well in older people: 93% of the time at ages 65 to 84 against "
        "99.9% at 20 to 38, in treadmill recordings of 140 people. The rest was mostly labelled "
        "stair ascent, and their stairs are untested. Check every bout by hand in older people.",
        "Stairs up can be read as walking in a new laboratory. In 119 men recorded on steps only "
        "10 cm high, 45% of stair ascent was recognised and 36% was called walking. Check "
        "stair-ascent and walking bouts by hand, above all on low steps.",
        "There is no rest class. Rest appears in the training data only within the sit-to-stand "
        "recordings, where it is 86.5% of windows, so sitting or standing still is usually "
        "labelled sit to stand. Exclude those bouts, or read their duration with care.",
        _missing_movement(settings),
        "Inference is offline-batch only: normalisation statistics are computed over the whole "
        "recording, so there is no live/streaming prediction path (see TD-02).",
    ]


@router.get("/v1/models/current", response_model=ModelCardResponse, summary="Current model card")
def current_model_card() -> ModelCardResponse:
    settings = get_settings()
    artefact_dir = Path(settings.artefact_dir).resolve()
    manifest = get_manifest(str(artefact_dir))
    ensemble = get_ensemble(str(artefact_dir))

    svm_holdout = manifest["models"]["svm"]["holdout"]
    ensemble_holdout = manifest["ensemble"]["holdout"]
    window = manifest["window"]
    preprocessing = manifest["preprocessing"]

    if settings.predictor == PredictorMode.SVM_ONLY:
        active_version, active_sha256 = ensemble.svm.version, ensemble.svm.artefact_hash()
    else:
        active_version, active_sha256 = ensemble.version, ensemble.artefact_hash()

    blended = settings.normalisation is Normalisation.BLEND
    blend_row = (
        [
            LosoRegime(
                regime="calibration blend",
                label=(
                    "Leave-one-subject-out over 40 subjects, normalisation statistics blended "
                    "equally from the whole recording and the participant's calibration "
                    "(ADR-006). Measured with the earlier 250 ms windows, where statistics "
                    "from the recording alone give 0.845. The calibration windows are not scored."
                ),
                macro_f1=LOSO_BLEND_MACRO_F1,
                n_subjects=40,
                describes_this_system=True,
            )
        ]
        if blended
        else []
    )
    return ModelCardResponse(
        active_predictor=settings.predictor,
        active_version=active_version,
        active_sha256=active_sha256,
        loso_accuracy=[
            *blend_row,
            LosoRegime(
                regime="transductive",
                label=(
                    "40 subjects, left out of training in groups of eight, normalisation "
                    "statistics computed over the whole recording, every window scored. Each "
                    "recording holds one movement, so sessions with changes score differently."
                ),
                macro_f1=LOSO_TRANSDUCTIVE_MACRO_F1,
                n_subjects=40,
                describes_this_system=not blended,
            ),
            LosoRegime(
                regime="causal",
                label=(
                    "The thesis's 250 ms models with statistics estimated from past samples only, "
                    "as a real-time system would have to. Reported so the other figures cannot "
                    "be mistaken for streaming ones; MyoLens does not run in this regime "
                    "(TD-02)."
                ),
                macro_f1=LOSO_CAUSAL_MACRO_F1,
                n_subjects=40,
                describes_this_system=False,
            ),
        ],
        accuracy_regimes=[
            AccuracyRegime(
                predictor=PredictorMode.SVM_ONLY,
                label=(
                    "SVM only (Freq-72) -- the fallback, not the default. Held out, n = 3 "
                    "subjects: indicative, not a substitute for the LOSO figure above."
                ),
                macro_f1=svm_holdout["macro_f1"],
                balanced_acc=svm_holdout["balanced_acc"],
                n_windows=svm_holdout["n_windows"],
            ),
            AccuracyRegime(
                predictor=PredictorMode.ENSEMBLE,
                label=(
                    "SVM + ResNet-SE+CD soft-vote ensemble -- the default. Held out, n = 3 "
                    "subjects: indicative, and higher than the n = 40 LOSO figure above, which "
                    "is the one to quote."
                ),
                macro_f1=ensemble_holdout["macro_f1"],
                balanced_acc=ensemble_holdout["balanced_acc"],
                n_windows=ensemble_holdout["n_windows"],
            ),
        ],
        held_out_validation=HeldOutValidation(
            holdout_subjects=manifest["holdout_subjects"],
            training_subjects_n=len(manifest["training_subjects"]),
            n_windows=ensemble_holdout["n_windows"],
            seed=manifest["seed"],
        ),
        training_protocol=TrainingProtocol(
            created_utc=manifest["created_utc"],
            window_ms=window["ms"],
            step_ms=window["step_ms"],
            bandpass_hz=preprocessing["bandpass_hz"],
            bandpass_order=preprocessing["bandpass_order"],
            envelope_ms=preprocessing["envelope_ms"],
            normalisation_mode=manifest["normalisation"]["mode"],
        ),
        classes=list(CLASSES),
        montage_channels=list(MONTAGE),
        montage_contract_version=MONTAGE_CONTRACT_VERSION,
        failure_modes=_failure_modes(manifest, settings),
        intended_use=INTENDED_USE_STATEMENT,
    )
