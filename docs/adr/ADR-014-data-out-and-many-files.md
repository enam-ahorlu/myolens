# ADR-014: Results as data, and many files at once

**Status** Accepted · **Date** 2 January 2027

## Context

The only export was a PDF for one session, so using the results in a study meant typing them over.
Files went in one at a time. Both were left out of the first release to save time, not on principle.

## Decision

- **Two CSV tables.** *Results* has one row for each movement in each recording, *movement times* one
  for each bout. Both cover approved recordings only, as the PDF does.
- **The browser builds them** from the figures the results page already reads. There is no second
  calculation that could disagree, no new route, and no long request for a large study.
- **All or nothing.** If one recording cannot be read, no file is made and the reason is shown. A table
  that quietly lacked a recording could change a study's result.
- **A batch is one participant's files**, sent and labelled in turn. A bad file is named and skipped.
  Approval stays one recording at a time.
- **A recording can carry a code**, because thirty recordings told apart only by date cannot be matched
  to their files. The code comes from the file name, and file names can hold a person's name. So it is
  off by default, the screen asks that it identify nobody, and it allows only letters, digits, `-`
  and `_`.

## Consequences

**Good.** A study can go from files to a statistics program without retyping.

**Bad.** The page must stay open during a batch, and the hourly limit of 30 labelled recordings still
applies. The code's alphabet cannot stop a name such as `JaneDoe`; only the person can.

**Limits.** Strength is a percentage of each participant's calibration, or of their own peak without one
(ADR-015). The pages say so beside the
download, and each row carries the calibration version.
