# ADR-009: Show the models 500 ms around each window

**Status** Accepted when merged · **Date** 29 December 2026

## Context

The models saw 250 ms at a time, the length the thesis chose for a prosthesis that must react at once.
MyoLens analyses finished recordings, so it does not need that. The diagnosis of December 2026 found
that how much time the models see limits the scores more than the choice of classifier.

## Decision

Each 250 ms window still gets one label every 125 ms, so bouts, corrections and metrics keep their
timing. For that label the models now see the 500 ms around the window's centre, moved inward at the
ends of the recording. Averaging the envelope in pairs keeps the network's input at 480 points. Both
models were retrained on the same 37 people with the same settings.

## Evidence

Rules were written before each test. Every score is macro-F1 on people the models had not seen.

| Test | 250 ms | 500 ms | People better |
|---|---|---|---|
| ENABL3S, continuous circuits, full clean-up | 89.1 | 91.0 | 9 of 10 |
| MyPredict 1, continuous circuits, full clean-up | 88.1 | 91.8 | 10 of 10 |
| SIAT-LLMD, single windows, no clean-up | 85.7 | 93.5 | 40 of 40 |

The first two rows are the better guide to real sessions, because the clean-up already uses
neighbouring windows. On the three demo sessions, with the models served, window
accuracy after the clean-up is 0.958 (0.945 before), all 22 bouts are found and right, and 1 is flagged
instead of 7.

The review limit of ADR-008 was checked again on the ENABL3S results. With 500 ms it marks 9.7% of
bouts instead of 18.4%, and catches 55% of the wrong ones instead of 75%. Fewer bouts are wrong, 36
instead of 46, but 16 of them go unmarked instead of 12. It passed the rule set beforehand and stays at
0.28.

## Alternatives considered

**1,000 ms.** It scored 0.7 to 1.0 higher still, but on ENABL3S only 7 of 10 people improved, so it
failed its rule.

## Consequences

**Good.** Better labels from the same recordings, with a network of the same size.

**Bad.** A recording or calibration block now has to last 500 ms. A ten-minute session took 15.5 s to
classify on the test machine instead of 12.9 s, with the same memory. Figures measured with 250 ms
models, such as the cost of a missing movement and the blend of ADR-006, have not been measured again.

**Limits.** Healthy adults. In SIAT-LLMD each recording holds one movement, so its slices never cross
from one movement into another. Sessions segmented before the change keep their labels until they are
segmented again.
