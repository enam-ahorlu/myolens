# ADR-007: Let a model of the participant vote beside the ensemble

**Status** Proposed, built and switched off · **Date** 24 December 2026

## Context

Every participant already records a labelled calibration. MyoLens uses it to decide which movements
may appear and to scale amplitudes, but not to classify. The thesis found that calibration labels help:
with 25 windows per movement, retraining the models raised macro-F1 from 81.6 to 85.3. Retraining needs
a GPU or the training data, and the service has neither.

A lighter method was tested on the 40 thesis subjects, leave-one-subject-out, with rules fixed before
the results: a logistic regression on the participant's own calibration windows, averaged with the SVM
and the network.

| Test | Without | With | Gain (95% CI) |
|---|---|---|---|
| Ensemble, full session, session normalisation | 85.2 | 86.7 | +1.4 (0.5 to 2.6) |
| The same, not scoring the 25 windows of each movement after calibration | 84.3 | 84.7 | +0.4 (-0.6 to 1.7) |
| SVM only, one movement missing, session normalisation | 71.3 | 77.3 | +6.0 (4.3 to 8.0) |
| SVM only, one movement missing, equal blend (ADR-006) | 76.9 | 81.3 | +4.3 (2.8 to 6.1) |

## Decision

Fit the model when a calibration is registered, store it with the calibration, and average it as an
equal third vote. The setting is `MYOLENS_PERSONAL_MODEL=true`. **The default stays off** until the
ensemble passes the same rules under the normalisation MyoLens will use.

The regularisation strength is the library default and the vote is unweighted. Nothing was tuned.
Movements count equally in the fit, however many windows each has. Each session records whether the
model voted.

## Alternatives considered

**Linear discriminant analysis.** It failed the rules: too many subjects got worse.

**Fine-tuning the network.** Stronger in the thesis, but needs PyTorch in the serving image and far
more compute per calibration.

**Weighting the vote.** A weight would have to be chosen on data, and there is no held-out set for it.

## Consequences

**Good.** The model is scaled by the calibration alone, so its vote on a window does not depend on what
else the session contains. That is where session normalisation is weakest. Fitting takes about 20 ms.

**Bad.** A wrongly labelled calibration now affects classification as well as scaling. The published
0.858 was measured without this vote, so switching it on needs a new figure.

**Limits.** Healthy adults, and calibration taken from the same recording as the session. On complete
sessions the gain may be close to zero. With 5 calibration windows per movement the method did harm;
MyoLens requires 20.
