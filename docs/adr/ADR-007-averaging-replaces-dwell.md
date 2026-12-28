# ADR-007: Average neighbouring windows in place of a minimum dwell

**Status** Proposed, not merged · **Date** 28 December 2026

## Context

D6 cleaned the window labels with a five-window vote and then a minimum dwell of 0.8 to 1.2 s per
movement. In continuous recordings a flight of stairs often lasts under two seconds, and the dwell
absorbs such bouts into the walking around them.

The change was tested on two public datasets of continuous sessions, 10 people each, with the rules
written beforehand. The models were retrained on each dataset, leave-one-person-out, with 7 and 6
muscles, so these are tests of the method and not of the served models.

| | ENABL3S, vote and dwell | ENABL3S, averaging | MyPredict 1, vote and dwell | MyPredict 1, averaging |
|---|---|---|---|---|
| Macro-F1 | 80.7 | 90.0 | 87.4 | 89.5 |
| True bouts missed | 7.7% | 1.3% | 14.0% | 4.7% |
| Found bouts that are false | 2.2% | 5.1% | 2.3% | 10.9% |

ENABL3S passed every rule. On MyPredict 1 the gain was 2.2 points (8 of 10 people, p = 0.037) and the
rule asked for 3.0, so the change is not adopted on that evidence alone.

## Proposal

Average the probabilities of nine neighbouring windows (1.25 s), then apply the five-window vote. Drop
the minimum dwell.

## Alternatives considered

**Averaging without the vote.** The same score, with more false bouts (10.0% and 14.9%).

**The support vector machine's margins instead of its probabilities.** No reliable gain in the ensemble.

## Consequences

**Good.** Far fewer real bouts are lost, which a reviewer cannot easily notice.

**Bad.** More short false bouts reach the reviewer. The review flags were set for the old rule and have
not been reset.
