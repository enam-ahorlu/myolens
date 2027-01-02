# ADR-015: Label sessions without a calibration

**Status** Accepted when merged · **Date** 2 January 2027 · Changes FR-02

## Context

MyoLens refused a session until the participant had a labelled calibration recording. Few clinics have
one: someone must mark which movement is in each row. Yet its labels do not help recognition. It
limits the movements, sets each muscle's 100% level, and checks that the signal looks as expected.

## Evidence

40 people of the thesis data. Each movement was cut into quarters, two standing for the calibration and
two for the session. The figures show how far results moved when the session's own peak replaced the
calibration's. The limit, set beforehand, was 5 points.

| Session holds | Co-contraction, knee | Co-contraction, ankle | Time active | Wrongly called unfamiliar (limit 5%) |
|---|---|---|---|---|
| All four movements | 4.0 | 2.8 | 4.96 | 0% |
| Walking, sit to stand | **8.6** | **6.8** | **11.5** | 0% |
| Walking only | **18.1** | 1.8 | **23.1** | **12.5%** |

Bold figures failed. This was a second run. A first, which cut each movement into halves, failed nearly
everything. Its halves held different exercises, because people seem to change their leading leg
midway through the stairs. The cut was changed after seeing that, so the passes are weaker evidence than
a pass at the first try.

## Decision

- **No calibration is allowed.** All four movements are then possible, unless the clinician unticks some.
- **Strength is a percentage of the muscle's own peak** in the approved bouts, and never called %CAL.
- **Only figures that passed are shown.** The others read "Not shown", with the reason.
- **The signal check warns** instead of refusing, and runs only when walking and sit to stand are both
  found. The plan allowed a refusal, but the test had no rest in it, so a refusal could be wrong.
- **A calibration that could not be used still stops the session.** That signal is known to be unsuitable.
- A later calibration does not change a session already labelled without one.

## Consequences

**Good.** One unlabelled recording is enough to start.

**Bad.** Single people differ more than the average: with all four movements, one value in twenty moved
by more than 13.5 points (knee), 7.4 (ankle) or 10.3 (time active). There is no agreement figure to
foretell how well a session will go, and the movements are not limited to those a person can do unless
the clinician says so.

**Limits.** Healthy people, one laboratory, and both parts from one visit with the electrodes in place.
