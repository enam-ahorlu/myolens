# ADR-007: Average neighbouring windows, and shorten the minimum dwell

**Status** Accepted when merged · **Date** 28 December 2026

## Context

D6 cleaned the window labels with a five-window vote and then a minimum dwell of 0.8 to 1.2 s per
movement. In continuous recordings a flight of stairs often lasts under two seconds, and the dwell
absorbed such bouts into the walking around them.

## Decision

1. Average the probabilities of nine neighbouring windows (1.25 s).
2. Apply the five-window majority vote.
3. Join any bout still shorter than six windows (0.75 s) to its longer neighbour, shortest first. The
   minimum is the same for every movement.

## Evidence

Two public datasets of continuous sessions, 10 people each, both models, with rules written before each
test. The models were retrained on each dataset, leave-one-person-out, with 7 and 6 muscles, so this
tests the method and not the served models. The 0.75 s was chosen on MyPredict 1 and judged once on
ENABL3S.

| | ENABL3S, old | ENABL3S, new | MyPredict 1, old | MyPredict 1, new |
|---|---|---|---|---|
| Macro-F1 | 80.7 | 89.7 | 87.4 | 88.9 |
| True bouts missed | 7.7% | 1.8% | 14.0% | 8.6% |
| Found bouts that are false | 2.2% | 2.1% | 2.3% | 5.2% |

On ENABL3S the gain is 9.0 points, for all 10 people (p = 0.002). **On MyPredict 1 it is 1.6 points, for
8 of 10 people, which could be chance (p = 0.13).** The MyPredict 1 column uses a setting chosen on the
other nine people each time.

On the three demo sessions, which use the served models, window accuracy rose from 0.778 to 0.945.

## Alternatives considered

**Averaging and the vote alone.** Slightly higher scores (90.0 and 89.5) and fewer missed bouts, but
5.1% and 10.9% of the bouts it finds are false.

**The support vector machine's margins instead of its probabilities.** No reliable gain in the ensemble.

**A best-sequence method that charges for every change of movement.** No better at the same share of
false bouts.

## Consequences

**Good.** Fewer real bouts are lost, which a reviewer cannot easily notice.

**Bad.** On one of the two datasets more false bouts reach the reviewer than before. A real bout under
0.75 s is still lost. The review flags (D8) were set for the old rule and have not been reset. Sessions
segmented before the change keep their old bouts until they are segmented again.

**Limits.** Young healthy adults. Both datasets had been used earlier to judge averaging.
