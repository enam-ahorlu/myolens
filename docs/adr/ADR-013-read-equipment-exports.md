# ADR-013: Read recordings as the equipment exports them

**Status** Accepted when merged · **Date** 2 January 2027

## Context

MyoLens took one file layout: nine exact column names in one order, millivolts, 1920 samples a second.
No common system exports that, so every recording had to be rewritten first. Refusing was the safe
choice while nothing better existed, because a wrong muscle order gives results that look right.

## Decision

A file in another layout is accepted once the person says what its columns hold.

- **Nothing about the muscles is guessed.** The browser finds where the table starts and suggests the
  time column. The person chooses the column of every muscle and the unit.
- **The description is checked.** Columns are taken by position, and their headings must still match, so
  a remembered description cannot misread a changed export. It is remembered in that browser only.
- **Other rates are converted to 1920** with a linear-phase filter that passes everything up to 450 Hz.
  Calibration blocks are converted one at a time.
- **Accepted rates are 1500 to 4000**, the range that passed the test below.
- **The original file is kept** and the description is stored with the session or calibration, so every
  later calculation reads it the same way. The report says that a file was converted.
- A file in MyoLens's own layout is read exactly as before.

## Evidence

Rules were written before the test. Live models 3.1.0, the three people left out of training, sessions
and calibrations, 1,014 windows. Other rates were imitated from the original recordings.

| Samples a second | Same label as the original | Accuracy | Largest change of a muscle's 100% level | |
|---|---|---|---|---|
| 1000 | 97.9% | -0.2 | 0.5% | failed (98% asked) |
| 1111 | 98.9% | -0.1 | 5.4% | failed (2% allowed) |
| 1259 | 98.6% | -0.4 | 2.9% | failed (2% allowed) |
| 1500 | 99.5% | +0.1 | 0.5% | passed |
| 1926 | 98.3% | -0.5 | 1.5% | passed |
| 2000 | 98.8% | -0.4 | 0.1% | passed |
| 2048 | 99.6% | -0.2 | 0.1% | passed |
| 2148 | 98.1% | -0.9 | 1.2% | passed |
| 3000 | 99.1% | 0.0 | 0.1% | passed |
| 4000 | 98.6% | -0.2 | 0.1% | passed |

This is the second run. The first found two faults in the test itself, a dropped first sample and joined
calibration blocks, which were corrected without changing the rules.

## Consequences

**Good.** Exports with other names, orders, units, separators, decimal marks and rates can be used as they
are, including those with lines of notes above the table.

**Bad.** The person can still choose the wrong column, and MyoLens cannot detect it. Reading a converted
file takes longer.

**Limits.** Three people, and imitated rates in place of other amplifiers. Binary formats such as C3D and
EDF are not read. Rates of about 1000 to 1260, which some wireless sensors use, missed their rules
narrowly and stay refused until a larger test.
