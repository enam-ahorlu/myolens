# Architecture decision records

One file per decision that was hard to make and would be expensive to reverse. Each records the
context that forced the choice, the alternatives that were genuinely considered, and the
consequences, including the bad ones.

A decision that had no plausible alternative is not an ADR, it is a fact. Those live in the SRS.

| # | Decision | Status |
|---|---|---|
| [ADR-001](ADR-001-onnx-serving.md) | Serve the models as frozen ONNX graphs behind an interface | Accepted |
| [ADR-002](ADR-002-signed-url-upload.md) | Upload recordings direct to Cloud Storage via V4 signed URL | Accepted |
| [ADR-003](ADR-003-transductive-normalisation.md) | Normalise per session, transductively, over the whole recording | Accepted |
| [ADR-004](ADR-004-app-level-auth.md) | Authenticate at the application, not at the Cloud Run boundary | Accepted |
| [ADR-005](ADR-005-deploy-from-ci.md) | Deploy from GitHub Actions, gated on the full test suite | Accepted |
| [ADR-006](ADR-006-blended-normalisation.md) | Blend calibration statistics into session normalisation | Withdrawn, off |
| [ADR-007](ADR-007-averaging-and-shorter-dwell.md) | Average neighbouring windows, and shorten the minimum dwell | Accepted |
| [ADR-008](ADR-008-review-flag-on-narrow-lead.md) | Flag bouts whose movement has only a narrow lead | Accepted |
| [ADR-009](ADR-009-longer-model-windows.md) | Show the models 500 ms around each window | Accepted |
| [ADR-010](ADR-010-learn-from-checked-recordings.md) | Learn from a participant's checked recordings | Accepted |
| [ADR-011](ADR-011-learn-from-continuous-recordings.md) | Train the models on continuous recordings from other laboratories | Accepted |
| [ADR-012](ADR-012-older-walkers.md) | Add older walkers to the training data | Accepted |
| [ADR-013](ADR-013-read-equipment-exports.md) | Read recordings as the equipment exports them | Accepted |
| [ADR-014](ADR-014-data-out-and-many-files.md) | Results as data, and many files at once | Accepted |
| [ADR-015](ADR-015-sessions-without-a-calibration.md) | Label sessions without a calibration | Accepted when merged |
