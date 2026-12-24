# ADR-006: Blend calibration statistics into session normalisation

**Status** Accepted · **Date** 24 December 2026 · **Amends** ADR-003

## Context

ADR-003 standardises a session by its own statistics. That assumes the session contains a normal mix
of movements, as every recording in the thesis did. A session with no sit-to-stand, or with little
rest, has different statistics, and the models then see shifted inputs.

A plan with fixed rules was written before the test was run. The served ensemble, 40 subjects,
leave-one-subject-out, calibration windows not scored:

| Statistics | One movement missing | Full sessions |
|---|---|---|
| Session only (ADR-003) | 0.790 | 0.845 |
| Calibration only | 0.838 | 0.817 |
| **Equal blend** | **0.843** | **0.849** |

Session-only normalisation loses 7.8 points of macro-F1 when a movement is missing, for all 40
subjects. The blend gains 5.4 points (95% CI 4.6 to 6.1, 39 of 40 subjects) and recovers 69% of the
loss. The SVM and the network each show the same on their own (70% and 74%). When a session has all
four movements but its rest is removed, the blend scores 0.717 against 0.619.

## Decision

Standardise by an equal blend of the session's statistics and those of the participant's own
calibration. This is the default. `MYOLENS_NORMALISATION=session` goes back to ADR-003.

Separately, the operator can say which movements were performed, and labels are limited to those. This
is on by default with every movement ticked. In the same test it raised the one-missing score from
0.790 to 0.836 without the blend, and from 0.843 to 0.872 with it.

## Alternatives considered

**Calibration only.** ADR-003 rejected it as unmeasured. It is now measured, and it fails: it loses 2.8
points on full sessions. It is the strongest when a session has little rest (0.778).

**Filling in the missing movements from calibration.** It scored higher (0.865) but depends on the
operator's declaration being right, and it is weaker when a session has little rest.

## Consequences

**Good.** One participant's calibration is used only for that participant, so NFR-03 holds between
participants. It has been reworded, because the calibration is a separate recording.

**Bad.** The thesis's 0.858 was measured without the blend and on every window, so it no longer
describes the service. The served figure is 0.849. A session without sit-to-stand is still weak:
0.712, up from 0.617. Sessions segmented before the change keep their old labels until they are
segmented again; each session records which statistics it used.

**Limits.** Healthy adults, sessions assembled from separate recordings, and calibration taken from
the same recordings as the session. On the three demo subjects the blend was not better in every
combination.
