# ADR-012: Add older walkers to the training data

**Status** Accepted when merged · **Date** 1 January 2027

## Context

Version 3.0.0 recognised 87% of the walking of people aged 65 to 84, against 99.7% at 20 to 38 (140 people
on a treadmill, a laboratory not used in training). Most of the missed time was called stairs up. The
training data held young adults almost only.

## Decision

2,400 windows of walking from 45 able-bodied people aged 50 and over (Van Criekinge et al., 2023, CC0) are
added to the 24,000 windows of ADR-011. Their recordings have four of the nine muscles and hold walking
only; the other muscles are zero, as in ADR-011. Everything else stays.

## Evidence

Rules were written before each test. Means of two training runs (seeds 42 and 43):

| Walking recognised, 70 people each | Recipe of 3.0.0 | With older walkers | With under-40s instead |
|---|---|---|---|
| 20 to 38 | 99.5% | 99.9% | 99.7% |
| 65 to 84 | 85.4% | 95.4% | 88.5% |

- At 65 to 84, 48 of 70 people improved and 3 got worse (p < 0.0001). Younger people from the same
  laboratory helped much less, so most of the gain comes from age.
- A model that merely says walking more often would lose stairs. On whole sessions of ENABL3S, Camargo and
  MyPredict 3, each left out of training, the score changed by +2.0, +0.6 and -0.4 points.
- The three people held out: 0.951 macro-F1 (0.936 before). Demo sessions: window accuracy 0.952 (0.963
  before), all 22 bouts found and right.
- Review flags at the same limit: 83.1% of wrong bouts caught (82.6% before), 28.3% of bouts marked (29.4%
  before). A ten-minute session takes as long as before.
- SIAT-LLMD, nine muscles, 40 people left out in groups of eight, single windows: 91.8 against 92.4 for the
  recipe of 3.0.0. The loss of 0.5 points (p = 0.03) is within the limit of 1.0, and no movement lost more
  than 0.8. MyoLens now shows 0.918. It showed 0.930 before, from a test at 1000 Hz; most of that
  difference comes from the test and not from the models.

**The released model on its own misses one limit.** The plan asked for a gap of at most 5 points between the
age groups. The mean of the two runs is 4.5. The released run, seed 42, leaves 6.6 (93.3% against 99.9%);
the other run reached 97.5% and was not chosen, because choosing by the test would flatter the result.

## Alternatives considered

**Adding stroke survivors too.** Their walking was then recognised 99.9% of the time, but MyPredict 3 lost
6.1 points and ENABL3S 1.1, mostly on stairs. It failed its rule and was dropped.

**Leaving the borrowed treadmill channels empty.** The gap grew, so they are not its cause.

## Consequences

**Good.** Fewer wrong bouts in older walkers, and walking after a stroke is recognised better: 96% on the
affected leg of 44 people, 91% before. Part of that may come from the shared laboratory.

**Bad.** On MyPredict 3, stairs up and down each lost about 2 points, and sessions like the thesis data
lose about half a point. The SVM file grows from 4.6 to 5.0 MB.

**Limits.** Walking only. Older people's stairs and sit-to-stand are untested, and so are the later-day
test, the calibration figure and the third vote of ADR-010 with these models.
