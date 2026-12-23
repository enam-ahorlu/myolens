# ADR-006: Blend calibration statistics into session normalisation

**Status** Proposed, built and switched off · **Date** 23 December 2026 · **Amends** ADR-003 once confirmed

## Context

ADR-003 standardises a session by its own statistics. That assumes the session contains a normal mix
of movements, as every recording in the thesis did. A session with no sit-to-stand, or with little
rest, has different statistics, and the models then see shifted inputs.

A plan with fixed rules was written before the test was run. On 40 subjects, leave-one-subject-out,
with the SVM:

| Statistics | One movement missing | Change on full sessions |
|---|---|---|
| Session only (ADR-003) | 0.713 | |
| Calibration only | 0.754 | -3.6 points |
| **Equal blend** | **0.769** | **+0.5 points** |

Session-only normalisation loses 8.1 points of macro-F1 when a movement is missing, for all 40
subjects. The blend recovers 70% of that.

## Decision

Standardise by an equal blend of the session's statistics and those of the participant's own
calibration. The setting is `MYOLENS_NORMALISATION=blend`. **The default stays `session`** until the
same test is run on the neural network and the ensemble, because the figures above are for the SVM
only.

Separately, the operator can say which movements were performed, and labels are limited to those. This
is on by default with every movement ticked. In the same test it raised the one-missing score from
0.713 to 0.785 without the blend, and from 0.769 to 0.815 with it.

## Alternatives considered

**Calibration only.** ADR-003 rejected it as unmeasured. It is now measured, and it fails: it loses 3.6
points on full sessions.

**Filling in the missing movements from calibration.** It scored higher (0.791) but depends on the
operator's declaration being right, and it is weaker when a session has little rest.

## Consequences

**Good.** One participant's calibration is used only for that participant, so NFR-03 holds between
participants. **NFR-03 also forbids sharing between sessions and must be reworded when this is
switched on.**

**Bad.** 0.858 was measured without the blend. Switching it on needs a new ensemble figure.

**Limits.** Healthy adults, sessions assembled from separate recordings, and calibration taken from
the same recordings as the session. On the three demo subjects the blend was not better in every
combination.
