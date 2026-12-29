# ADR-008: Flag bouts whose movement has only a narrow lead

**Status** Accepted when merged · **Date** 29 December 2026

## Context

D8 flagged a bout when its mean probability was under 0.60, or when stair descent and walking were
within 0.15 of each other. Those limits were set before the clean-up of ADR-007. With it, fewer bouts
are wrong, and the old flags caught under half of them.

## Decision

Flag a bout when its movement leads the next most likely one by less than 0.28, in the nine-window
averaged probabilities and averaged over the bout. One rule replaces both.

## Evidence

The limit was set on MyPredict 1 so that as many bouts are flagged as before, then judged once on
ENABL3S, with rules written first. Both are public datasets of continuous sessions, 10 people each. The
models were retrained on each, leave-one-person-out, so this tests the rule and not the served models.

| ENABL3S, 1,414 bouts, 34 wrong | Old flags | New flag |
|---|---|---|
| Wrong bouts caught | 47% (16) | 62% (21) |
| Flags on bouts that are right | 93% | 92% |
| Bouts flagged | 17.3% | 17.8% |

The new flag caught as many or more for all 10 people. In the three demo sessions, which use the served
models, all 22 bouts are right; the old flags mark 8 of them and the new one 7.

## Alternatives considered

**A small model that also uses the bout's length and movement.** On ENABL3S it caught 59% while flagging
33% of bouts.

## Consequences

**Good.** More wrong bouts are put in front of the reviewer for the same effort.

**Bad.** Most flags are still false alarms, and 13 of the 34 wrong bouts were not flagged, so an
unflagged bout is not a checked one.

**Limits.** The gain rests on five bouts. Young healthy adults. Sessions segmented before the change keep
their old flags. The limit has to be checked again whenever the models are retrained.
