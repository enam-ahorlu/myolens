# ADR-010: Learn from a participant's checked recordings

**Status** Accepted when merged · **Date** 30 December 2026

## Context

The models were trained in one laboratory. On recordings from another, with other people, amplifiers
and electrode positions, they lose accuracy. MyoLens already collects what could correct that: the
reviewer's approved movements. Until now they were used only for the session they belong to.

## Decision

Once a participant has five checked recordings, a small logistic regression is fitted to them and joins
the SVM and the network as an equal third vote on that participant's later sessions.

- **What counts.** An approved recording whose reviewer ticked "I checked every bout, and excluded the
  parts that are none of the four movements", with at least two movements. Older approvals do not count.
- **Learned once.** The first five such recordings are used and the model is then kept. No session it
  helped to label is ever learned from, so its own mistakes cannot feed back.
- **Movements it never saw** keep the ensemble's probability.
- **Switches.** A tick box on each run, "Run again without them" on a session it helped to label, and
  `MYOLENS_LEARN_FROM_CHECKED=false` to stop it for everyone.
- **Record.** The session and the audit log say which recordings were learned from, and the PDF report
  says how many. The model is stored under the participant and is never used for anyone else.

## Evidence

Rules were written before each test. Ten people per test, scored with macro-F1 on recordings the
personal model had not seen, after the full clean-up.

| Test | Without | With | People better |
|---|---|---|---|
| MyPredict 3, later days | 84.6 | 91.9 | 10 of 10 |
| ENABL3S, models from another laboratory | 80.1 | 87.5 | 9 of 10 |
| ENABL3S, models from the same laboratory (failed its rule) | | +0.1 | 5 of 10 |

MyoLens is in the situation of the second row. A further test on that row asked what an imperfect review
does:

| First five recordings | Change | People better | Worst person |
|---|---|---|---|
| Every mistake corrected, other parts excluded | +7.4 | 9 of 10 | -2.6 |
| Every mistake corrected, other parts left as proposed | +3.2 | 9 of 10 | -3.0 |
| Only flagged bouts corrected | +2.3 | 8 of 10 | -3.9 |
| Approved without any correction | -1.2 | 4 of 10 | -10.4 |

The last row is why the reviewer has to say that every bout was checked. The review limit of ADR-008
held: with the third vote it flags 27% of bouts instead of 36% and catches 83% of the wrong ones instead
of 80% (second row).

## Alternatives considered

**Learning from the calibration.** Tried earlier. On complete sessions the gain was close to zero.

**Learning from every approved session.** Rejected by the last row of the table.

**Retraining the network.** Needs PyTorch in the serving image and far more compute.

## Consequences

**Good.** Reviewing now improves the participant's next recordings. Five recordings of ten minutes take
about 17 s to learn from, once, on the test machine. Later sessions take no extra time to speak of.

**Bad.** The gain rests on the reviewer's word. A wrong tick cannot be taken back, because approval is
final; the switches are the remedy. In each ENABL3S test with fully checked
recordings, one person in ten got worse labels, by about 3 points.

**Limits.** The tests used six muscles, not the nine MyoLens uses, healthy adults, and the datasets' own
labels in place of a reviewer's. The published scores of the models are without this vote.
