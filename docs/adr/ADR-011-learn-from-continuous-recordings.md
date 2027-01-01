# ADR-011: Train the models on continuous recordings from other laboratories

**Status** Proposed, accepted when merged · **Date** 1 January 2027

## Context

Until now the models learned from SIAT-LLMD alone. It was recorded in one laboratory and each recording
holds one movement, whereas a MyoLens session runs from one movement into the next. Tests with four muscles
showed that continuous recordings from other laboratories help (+6.5 points on Camargo, which no earlier
test had used). None of those datasets has all nine MyoLens muscles.

## Decision

Both models are retrained on 24,000 windows of 500 ms. Half come from the same 37 SIAT-LLMD people as
before, half in equal shares from ENABL3S, MyPredict 1 and 3, and Camargo. A muscle that a recording lacks
is zero after scaling. Half of the SIAT-LLMD windows are cut down to the muscles of one of the other sets,
so that a missing muscle does not give away the laboratory. Model types, sizes, the equal vote and the
input stay as they were, and MyoLens still asks for all nine muscles.

## Evidence

Scores are macro-F1, with the full clean-up on continuous recordings. Rules were written before each test.

**First test: one of four rules failed.** `Base` had the same training without the continuous recordings.

| Judged on people left out | Base | New | Rule |
|---|---|---|---|
| ENABL3S, 10 people | 61.6 | 78.1 | passed |
| MyPredict 3, 10 people | 82.0 | 88.4 | passed |
| **Camargo, 22 people** | **97.0** | **97.4** | **failed: +0.3, and +1.5 was asked** |
| SIAT-LLMD, nine muscles, single windows, 40 people (base: the earlier recipe) | 93.2 | 93.0 | passed: at most 1.0 lower |

By the plan of that test the earlier models would have stayed. Camargo had little room left at 97.0, but
that was noticed after the result and does not undo the failure. The new models were prepared anyway, for a
decision at the merge.

**Second test: against the version 2.0.0 files themselves.** Each set was left out of training in turn,
with three seeds.

| Set | Version 2.0.0 | New | Found bouts that are false |
|---|---|---|---|
| ENABL3S | 51.7 | 77.8 | 42% to 20% |
| MyPredict 3 | 64.3 | 88.6 | 29% to 4% |
| Camargo | 87.1 | 96.8 | 30% to 8% |

40 of 42 people improved. This overstates the gain in MyoLens: three to five of the nine muscles were
missing, which version 2.0.0 had never practised.

On the three demo sessions, window accuracy is 0.963 (0.958 before) and all 22 bouts are found and right.

**The review limit of ADR-008 failed its check.** On the second test's recordings it catches 82% of the
wrong bouts, but marks 19.9% of all bouts where at most 17.8% was allowed. It stays at 0.28.

## Alternatives considered

**The network alone, without the SVM.** It scored 1.0 higher on Camargo but 2.7 lower on ENABL3S.

**Keeping version 2.0.0**, as the first plan said. This remains the alternative until the merge, and
reverting the merge restores it.

## Consequences

**Good.** The models have seen changes of movement, other amplifiers and up to 52 more people (MyPredict 1 and 3 may share some).

**Bad.** More bouts may be marked for review: 3 of 22 on the demo sessions instead of 1. The SVM file grows
from 2.5 to 4.6 MB and a ten-minute session takes 12.7 s instead of 11.5 s on the test machine.

**Limits.** No public recording has nine muscles, continuous movement and a new laboratory at once, so the
gain in real use is not known. Healthy adults only. The tests on older people and stroke survivors, the cost
of a missing movement and the third vote of ADR-010 have not been measured again with these models.
ENABL3S's page states no licence.
