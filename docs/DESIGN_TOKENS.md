# Design tokens

Source of truth: `frontend/src/styles/tokens.css`. Enforced by `scripts/verify_palette.py`,
which runs as its own CI job.

## Attribution

The visual language is adapted from the **MediCare Admin Dashboard UI Kit**, published on the
Figma Community and licensed **CC BY 4.0**. Attribution is a licence condition, not a courtesy,
so it is recorded here, in `tokens.css`, and in the third-party components section of
`DECLARATION.md`.

**What was taken:** the starting point for the neutral ramp, the near-monochrome surface treatment, the border-over-shadow elevation model, and the chip-based
status pattern.

**What was not taken:** the palette's semantic colours, all of which were re-derived (below);
the dark theme; and every layout, which comes from MyoLens's own ten screens.

## Why this kit suits this product

The kit is nearly monochrome, white cards on a very light canvas, near-black text, borders
rather than shadows, and a single restrained accent. On most products that reads as taste. Here
it is functional: **MyoLens has four task colours that carry meaning**, and they are legible in
proportion to how little else on screen competes for colour attention. A more colourful chrome
would not merely be busier, it would make the segmentation timeline harder to read.

The kit's own primary ramp is a teal that brackets MyoLens's existing `#0F5C73`, so the brand
colour survives the re-theme unchanged.

## The task colours were derived, not chosen

| Token | Value | Task | Contrast on white text |
|---|---|---|---|
| `--task-wak` | `#1D4ED8` | Level walking | 6.70:1 |
| `--task-ups` | `#115E59` | Stair ascent | 7.58:1 |
| `--task-dns` | `#B4400F` | Stair descent | 5.71:1 |
| `--task-stdup` | `#701A75` | Sit to stand | 10.03:1 |

Separation in CIEDE2000, under simulated dichromacy (Viénot, Brettel & Mollon 1999):

| Pair | Normal | Deuteranopia | Protanopia | Tritanopia |
|---|---|---|---|---|
| WAK / UPS | 33.8 | 25.2 | 29.5 | 8.7 |
| **WAK / DNS** | **47.9** | **70.7** | **62.5** | **72.5** |
| WAK / STDUP | 23.5 | 15.6 | 16.3 | 92.0 |
| UPS / DNS | 46.5 | 34.6 | 20.8 | 62.9 |
| UPS / STDUP | 35.5 | 14.7 | 26.2 | 78.0 |
| DNS / STDUP | 40.7 | 54.0 | 53.9 | 29.6 |

A ΔE near 1 is the just-noticeable difference; below about 10, two large flat fills start to read
as the same colour.

**DNS/WAK is held to a stricter floor than every other pair, and it is the strongest pair in the
table.** That is the whole point. Stair descent is the ensemble's weakest class (F1 0.81) and its
commonest confusion is DNS mistaken for WAK. 6.6% of descent windows, even after channel dropout
and ensembling more than halved it. A palette in which those two fills looked similar
would hide the system's known weakness behind a colour choice, the reviewer would be least able
to see a distinction exactly where the model is least reliable.

### The timeline, at its faintest

A bout block is drawn over `--bg-subtle` at an opacity that encodes model confidence, so the
colour that reaches the eye is not the token's own hex but `a x task + (1 - a) x track`. Nothing
checked that until now, and the omission sat exactly where it mattered: the gate covered flat
fills, and the one component that composites its colours was added afterwards and slipped past
it. At the original floor of 0.42 every task landed between **1.89:1 and 2.25:1** against the
track, against the **3:1** WCAG 2.1 SC 1.4.11 asks of a graphical object -- so the least-confident
bout, the one a reviewer most needs to notice, was the one nearest to invisible.

The floor is now **0.70**, the point at which all four clear it (stair descent binds, at 0.695).
`verify_palette.py` recomputes the composite on every push, so it cannot drift back down quietly.

The cost is stated rather than hidden: the usable opacity range narrows from 0.58 to 0.30, so the
confidence gradient is subtler than it was. Opacity was never the only channel carrying it -- the
bout table shows mean confidence numerically and each segment's accessible name states it in
words -- and a subtle gradient beats an invisible bout.

### What the check caught

The first candidate set used violet `#6D28D9` for sit-to-stand. It passes contrast comfortably
and looks fine. Under deuteranopia it and the walking blue collapse to a **ΔE of 0.38**, the two
most frequent tasks in a session, rendered indistinguishable for roughly one man in sixteen.

This was not visible by eye on a normal-vision monitor, and it would not have been found by
review. It was found because the property was computed.

### The limit that was accepted, and stated

WAK/UPS sits at ΔE 8.7 under **tritanopia**, below the threshold applied to the common
deficiencies. Tritanopia affects on the order of 0.01% of people and is not sex-linked, and every
alternative that fixed it broke a pair under deuteranopia or protanopia, which together affect
about 8% of men. The verifier therefore enforces ΔE ≥ 12 under normal, deuteranopic and
protanopic vision, and reports tritanopia without gating on it. Bout labels are also always
present as text, so colour is never the sole carrier.

## Why status colours live in a different register

The search that produced the table above also produced a negative result worth recording: **seven
mutually separable saturated colours do not exist within the dichromatic gamut.** Every candidate
for stair ascent that cleared the other three task colours collided with the verified-green or
the advisory-amber.

Rather than keep tuning hexes, the collision was removed by construction:

- **Task colours are the only saturated fills in the product.** They appear on the segmentation
  timeline and on task badges, and nowhere else.
- **Status is a chip**, a pale tint behind dark text, always with an icon and a word
  ("Insufficient", "Refused", "Sufficient"). It is never a large saturated block.

A burnt-orange bout block and an amber-tinted pill reading "Advisory" are not confusable objects
even though their base hues are close, because they differ in size, chroma, shape, and in
carrying a word. This also satisfies the rule that refusal and advisory must never be separable
by hue alone: `#7F1D1D` and `#B45309` are 18.6 L\* apart, carry different icons, and say different
things.

It is the same pattern the source kit uses, which is a reasonable sign it is the right one.

## Type

Geist (SIL Open Font Licence), a variable font, served from our own site and not from Google. It replaced
the kit's Plus Jakarta Sans on 30 December 2026. 14 px is the workhorse body size and 12 px carries labels,
because this is a data-dense clinical tool and vertical space on the review screen is the scarcest resource
in the product. Page titles are 40 px, 30 px on the review page and on phones. The 56 px size is for the
sign-in headline. Large type is set tight; small type is not.

## The December 2026 redesign

- **Paper, ink and one accent.** White bars and cards on a neutral grey, near-black type, teal for links,
  signals and selection. The main action is ink black (`--ink`). An earlier version had a dark teal top
  that faded into the page with faint signals behind it. Enam found it unclean, so it is gone: no
  gradients, and nothing decorative behind the content.
- **Colour belongs to the movements.** They are solid on the timeline. In lists and tables a movement is a
  small square of its colour beside its name (`TaskBadge`).
- **The notice** sits in the top bar on every page: dark text, amber icon.
- **Bars line up with the page** under them at every width (`--gutter`).
- **Two columns where a page would be half empty**: the page's main job on the left, what supports it
  on the right (`.page--main-aside`).
- **The sign-in picture is real output.** Six muscles and eight movements from the demonstration
  recording in `backend/artifacts/demo`, stored in `frontend/src/lib/demoPicture.ts`.
- **One icon set**, drawn in `components/Icon.tsx`. Icons stand beside actions and steps, never as
  ornaments on headings.
- **Every page opens the same way**, with `PageHeader`: where it sits, its title, one line about it,
  and its main actions.
- **Four steps under the title** of the calibration and session pages (`RecordingSteps`): calibrate,
  upload, review, results. The current one is solid, finished ones carry a tick.
- **Waiting looks like waiting.** Grey lines where content will appear (`Loading`), and a bar with
  words while a file is sent or labelled (`Working`).
- **Movement names are written out.** Codes appear only in files and under narrow timeline blocks.
- **Numbers are right-aligned** in tables (`.num`), in figures of equal width.
- **The leg drawing** (`LegDrawing`) works out its spots from the published rules. A dashed ring marks
  a position with no exact published match.
- **The PDF report** uses the same colours and movement names (`session_report.py`).
- **Motion is short and only on change**: a page, dialog or message fades in, a control eases. None of
  it runs when the system asks for reduced motion.
- **Accessibility is checked on every push**: `e2e/accessibility.spec.ts` runs axe on every kind of page
  a clinician sees.
- **Radius** is 8 px on controls and 16 px on cards. Signals stay square.
- **Secondary text is darker** (`#56616A`, was `#6C7278`), so it passes WCAG AA on every pale surface.

Reinecke et al. (CHI 2013) found that a page's visual complexity affects its first impression far
more than its colourfulness. That is why the design relies on type, space and alignment. Apple's
guidelines ask that every element earn its place, and Linear reports the same from its own redesign: fewer
lines, fewer icons, greyer neutrals.

## What is deliberately absent

**No dark theme.** Item 20 on the anti-creep list. The kit ships one; adopting it would mean
re-deriving and re-verifying every task and status colour against a dark surface, which is the
entire analysis above done a second time, for an item that carries no marks and no clinical
benefit.

**No movement.** A page fades in and controls ease between their states. Nothing slides or bounces,
and people who ask their system for less motion get none.

**No shadow-heavy elevation.** Borders carry structure. A page of drop-shadowed cards reads as a
page of floating objects; a clinical table should read as one surface.

**The layout goes down to 360 px** since December 2026. Below 1000 px the review stacks.
