#!/usr/bin/env python3
"""Palette accessibility gate.

The four task colours are not decoration. A clinician reads the segmentation timeline by colour
before reading any label, and the model's worst confusion is stair-descent against level walking
-- so a palette in which DNS and WAK are hard to tell apart would hide the system's known
weakness behind a colour choice. That makes the palette a correctness property, and correctness
properties belong in CI.

This script fails the build if:

  * any fill that carries white text drops below WCAG AA contrast (4.5:1),
  * any two task colours become hard to separate under normal, deuteranopic or protanopic
    vision, or
  * the DNS/WAK pair specifically falls below a much stricter floor.

Colour-vision deficiency is simulated with the Vienot, Brettel & Mollon (1999) LMS-plane
projection. Separation is measured in CIEDE2000, which is perceptually uniform enough that one
threshold means the same thing across the whole gamut: a delta-E near 1 is the just-noticeable
difference, and below about 10 two large flat fills start to read as the same colour.

Usage::

    python scripts/verify_palette.py           # from the repository root
    python scripts/verify_palette.py --table   # print the full matrix, then check
"""

from __future__ import annotations

import argparse
import itertools
import math

# --------------------------------------------------------------------------------------------
# The palette. Task colours are the ONLY saturated fills in the product; status is expressed as
# a tinted chip with an icon and a word, in a lower-chroma register, and therefore does not
# compete with these for hue. See docs/DESIGN_TOKENS.md for why that separation exists.
# --------------------------------------------------------------------------------------------
TASK = {
    "task/wak": "#2B57B8",    # level walking
    "task/ups": "#0F5F55",    # stair ascent
    "task/dns": "#A5451F",    # stair descent
    "task/stdup": "#6A2464",  # sit to stand
}
# The same four on midnight: the sign-in picture and the review stage. They never carry text, so
# they answer to the graphical floor and to each other, not to white.
TASK_ON_NIGHT = {
    "night/wak": "#6A86CC",
    "night/ups": "#6DBFA7",
    "night/dns": "#DA7952",
    "night/stdup": "#C9A5CB",
}
NIGHT = "#0B1A20"
STATUS = {
    "status/flag": "#7F1D1D",  # refusal  - the system will not proceed
    "status/warn": "#B45309",  # advisory - the system proceeds, with a named caveat
    "status/ok": "#15803D",    # verified, sufficient, approved
}
BRAND = {"brand/primary": "#0E5566"}

WHITE = "#FFFFFF"

# --------------------------------------------------------------------------------------------
# I6 (SRS §4.2): "WCAG 2.1 AA contrast | Should | Automated check." Until this list existed the
# automated check only covered the four task-badge fills against white -- correct for what a
# task badge actually renders, but not "an automated check" of the product's contrast in any
# broader sense. These are the foreground/background pairs every other screen actually renders,
# read straight out of global.css/tokens.css/StatusChip.tsx, so a token change that quietly
# breaks body text, a button, or a status chip's *tinted* background (as opposed to the raw hex
# against white, which is not how status colours are ever shown) fails CI here too.
# --------------------------------------------------------------------------------------------
TEXT_PAIRS = {
    "text-primary on bg-canvas (page background)": ("#0B1A20", "#F1F4F3"),
    "text-primary on bg-surface (cards, tables)": ("#0B1A20", "#FFFFFF"),
    "text-secondary on bg-surface (muted copy, footer link)": ("#56616A", "#FFFFFF"),
    "text-secondary on bg-canvas": ("#56616A", "#F1F4F3"),
    "text-on-fill on brand-primary (numbered electrode)": ("#FFFFFF", "#0E5566"),
    "brand-hover on bg-surface (link hover)": ("#0A4250", "#FFFFFF"),
    "brand-primary on bg-surface (links)": ("#0E5566", "#FFFFFF"),
    "text-secondary on bg-subtle": ("#56616A", "#EDF0EF"),
    "text-secondary on brand-subtle (hovered row)": ("#56616A", "#E6EFF0"),
    "brand-primary on brand-subtle (icon in a hovered file picker)": ("#0E5566", "#E6EFF0"),
    "text-on-fill on ink (main button, current step)": ("#FFFFFF", "#0B1A20"),
    "text-on-fill on ink-hover (button hover)": ("#FFFFFF", "#1E3540"),
    "night-text on night-raised (current page in the frame)": ("#F2F5F4", "#15282F"),
    "night-text-soft on night (frame links, sign-in text)": ("#A9BBC0", "#0B1A20"),
    "champagne on night (notice on the sign-in page)": ("#C9B483", "#0B1A20"),
    "status-flag on its own tint (refusal chip, as rendered)": ("#7F1D1D", "#FEF2F2"),
    "status-warn on its own tint (advisory chip, as rendered)": ("#B45309", "#FFFAEB"),
    "status-ok on its own tint (verified chip, as rendered)": ("#15803D", "#F0FDF4"),
    "status-excluded on bg-subtle (excluded chip, as rendered)": ("#5B6167", "#EDF0EF"),
}

# --------------------------------------------------------------------------------------------
# The timeline (E1) draws each bout as a task-coloured block whose *opacity* encodes model
# confidence, over --bg-subtle. Nothing checked that, and the omission was exactly where it
# mattered: the palette gate covered flat fills, while the one component that composites its
# colours was added later and slipped past. At the original floor of 0.42 every task landed
# between 1.89:1 and 2.25:1 against the track -- so the least-confident bout, the one a reviewer
# most needs to notice, was the one nearest to invisible.
#
# WCAG 2.1 SC 1.4.11 (Non-text Contrast) asks 3:1 of a graphical object required to understand
# the content. A bout block is exactly that.
# --------------------------------------------------------------------------------------------
TIMELINE_TRACK = "#EDF0EF"   # --bg-subtle, the track a bout is drawn over
CONFIDENCE_OPACITY_FLOOR = 0.70  # mirrors lib/tasks.ts and --confidence-opacity-floor
MIN_GRAPHICAL_CONTRAST = 3.0  # WCAG 2.1 SC 1.4.11

MIN_CONTRAST = 4.5           # WCAG 2.1 AA, normal text
MIN_TASK_SEPARATION = 12.0   # any two task fills, under common vision types
MIN_DNS_WAK = 30.0           # the pair the model confuses: held to a much stricter floor
COMMON_VISION = ("normal", "deuteranopia", "protanopia")
ALL_VISION = (*COMMON_VISION, "tritanopia")


# ---------------------------------------------- colour space
def hex_rgb(h: str) -> tuple[float, float, float]:
    h = h.lstrip("#")
    return tuple(int(h[i : i + 2], 16) / 255 for i in (0, 2, 4))  # type: ignore[return-value]


def _linear(c):
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


def _delinear(c):
    return tuple(
        12.92 * v if v <= 0.0031308 else 1.055 * (max(v, 0.0) ** (1 / 2.4)) - 0.055 for v in c
    )


def contrast(a: str, b: str) -> float:
    def lum(h):
        r, g, bl = _linear(hex_rgb(h))
        return 0.2126 * r + 0.7152 * g + 0.0722 * bl

    hi, lo = max(lum(a), lum(b)), min(lum(a), lum(b))
    return (hi + 0.05) / (lo + 0.05)


def _lab(rgb):
    r, g, b = _linear(rgb)
    X = 0.4124 * r + 0.3576 * g + 0.1805 * b
    Y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    Z = 0.0193 * r + 0.1192 * g + 0.9505 * b

    def f(t):
        return t ** (1 / 3) if t > 216 / 24389 else (841 / 108) * t + 4 / 29

    fx, fy, fz = f(X / 0.95047), f(Y / 1.0), f(Z / 1.08883)
    return 116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)


def ciede2000(rgb1, rgb2) -> float:
    L1, a1, b1 = _lab(rgb1)
    L2, a2, b2 = _lab(rgb2)
    C1, C2 = math.hypot(a1, b1), math.hypot(a2, b2)
    Cb = (C1 + C2) / 2
    G = 0.5 * (1 - math.sqrt(Cb**7 / (Cb**7 + 25**7))) if Cb > 0 else 0.5
    a1p, a2p = (1 + G) * a1, (1 + G) * a2
    C1p, C2p = math.hypot(a1p, b1), math.hypot(a2p, b2)
    h1p = math.degrees(math.atan2(b1, a1p)) % 360
    h2p = math.degrees(math.atan2(b2, a2p)) % 360
    dLp, dCp = L2 - L1, C2p - C1p
    if C1p * C2p == 0:
        dhp = 0.0
    elif abs(h2p - h1p) <= 180:
        dhp = h2p - h1p
    elif h2p - h1p > 180:
        dhp = h2p - h1p - 360
    else:
        dhp = h2p - h1p + 360
    dHp = 2 * math.sqrt(C1p * C2p) * math.sin(math.radians(dhp) / 2)
    Lbp, Cbp = (L1 + L2) / 2, (C1p + C2p) / 2
    if C1p * C2p == 0:
        hbp = h1p + h2p
    elif abs(h1p - h2p) <= 180:
        hbp = (h1p + h2p) / 2
    elif h1p + h2p < 360:
        hbp = (h1p + h2p + 360) / 2
    else:
        hbp = (h1p + h2p - 360) / 2
    T = (
        1
        - 0.17 * math.cos(math.radians(hbp - 30))
        + 0.24 * math.cos(math.radians(2 * hbp))
        + 0.32 * math.cos(math.radians(3 * hbp + 6))
        - 0.20 * math.cos(math.radians(4 * hbp - 63))
    )
    Rc = 2 * math.sqrt(Cbp**7 / (Cbp**7 + 25**7)) if Cbp > 0 else 0.0
    Sl = 1 + (0.015 * (Lbp - 50) ** 2) / math.sqrt(20 + (Lbp - 50) ** 2)
    Sc, Sh = 1 + 0.045 * Cbp, 1 + 0.015 * Cbp * T
    Rt = -math.sin(math.radians(2 * (30 * math.exp(-(((hbp - 275) / 25) ** 2))))) * Rc
    return math.sqrt(
        (dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh)
    )


# ---------------------------------------------- dichromacy (Vienot, Brettel & Mollon 1999)
_RGB2LMS = ((17.8824, 43.5161, 4.11935), (3.45565, 27.1554, 3.86714), (0.0299566, 0.184309, 1.46709))
_LMS2RGB = (
    (0.080944, -0.130504, 0.116721),
    (-0.0102485, 0.0540194, -0.113615),
    (-0.000365294, -0.00412163, 0.693513),
)
_SIM = {
    "protanopia": ((0, 2.02344, -2.52581), (0, 1, 0), (0, 0, 1)),
    "deuteranopia": ((1, 0, 0), (0.494207, 0, 1.24827), (0, 0, 1)),
    "tritanopia": ((1, 0, 0), (0, 1, 0), (-0.395913, 0.801109, 0)),
}


def _mul(m, v):
    return tuple(sum(m[i][j] * v[j] for j in range(3)) for i in range(3))


def as_seen(hex_colour: str, vision: str):
    """The colour as a person with the named vision type perceives it."""
    rgb = hex_rgb(hex_colour)
    if vision == "normal":
        return rgb
    return _delinear(_mul(_LMS2RGB, _mul(_SIM[vision], _mul(_RGB2LMS, _linear(rgb)))))


def separation(a: str, b: str, vision: str) -> float:
    return ciede2000(as_seen(a, vision), as_seen(b, vision))


# ---------------------------------------------- the checks
def composite(foreground: str, background: str, alpha: float) -> str:
    """The colour actually rendered when ``foreground`` is drawn at ``alpha`` over ``background``.

    Source-over compositing. Contrast has to be measured against what reaches the eye, not
    against the token's nominal hex -- a half-transparent block is not the colour it declares.
    """
    fg, bg = hex_rgb(foreground), hex_rgb(background)
    blended = tuple(alpha * f + (1 - alpha) * b for f, b in zip(fg, bg, strict=True))
    return "#" + "".join(f"{round(c * 255):02X}" for c in blended)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--table", action="store_true", help="print the full matrix first")
    args = parser.parse_args()

    failures: list[str] = []
    everything = {**TASK, **STATUS, **BRAND}

    if args.table:
        print(f"{'pair':32s}" + "".join(f"{v[:9]:>11s}" for v in ALL_VISION))
        print("-" * 76)
        for a, b in itertools.combinations(TASK, 2):
            row = "".join(f"{separation(TASK[a], TASK[b], v):11.1f}" for v in ALL_VISION)
            mark = "  <- model confuses these" if {a, b} == {"task/dns", "task/wak"} else ""
            print(f"{a.split('/')[1] + ' / ' + b.split('/')[1]:32s}{row}{mark}")
        print()

    for name, colour in everything.items():
        ratio = contrast(colour, WHITE)
        if ratio < MIN_CONTRAST:
            failures.append(
                f"{name} ({colour}) is {ratio:.2f}:1 against white text, below the {MIN_CONTRAST}:1 "
                f"WCAG AA floor."
            )

    for name, (fg, bg) in TEXT_PAIRS.items():
        ratio = contrast(fg, bg)
        if ratio < MIN_CONTRAST:
            failures.append(
                f"{name}: {fg} on {bg} is {ratio:.2f}:1, below the {MIN_CONTRAST}:1 WCAG AA floor."
            )

    # The timeline at its faintest: every task must still be visible against the track.
    drawn = [(*item, TIMELINE_TRACK) for item in TASK.items()]
    drawn += [(*item, NIGHT) for item in TASK_ON_NIGHT.items()]
    for name, colour, track in drawn:
        rendered = composite(colour, track, CONFIDENCE_OPACITY_FLOOR)
        ratio = contrast(rendered, track)
        if ratio < MIN_GRAPHICAL_CONTRAST:
            failures.append(
                f"{name} on the timeline at the confidence-opacity floor "
                f"({CONFIDENCE_OPACITY_FLOOR:.2f}) renders as {rendered} and is {ratio:.2f}:1 "
                f"against the track {track}, below WCAG 1.4.11's "
                f"{MIN_GRAPHICAL_CONTRAST}:1. The least-confident bout is the one the reviewer "
                f"most needs to see."
            )

    pairs = [
        (a, b, colours)
        for colours in (TASK, TASK_ON_NIGHT)
        for a, b in itertools.combinations(colours, 2)
    ]
    for a, b, colours in pairs:
        for vision in COMMON_VISION:
            d = separation(colours[a], colours[b], vision)
            if d < MIN_TASK_SEPARATION:
                failures.append(
                    f"{a} and {b} are only dE {d:.1f} apart under {vision} "
                    f"(floor {MIN_TASK_SEPARATION}). Two task fills that close read as one."
                )

    for vision in ALL_VISION:
        d = min(
            separation(TASK["task/dns"], TASK["task/wak"], vision),
            separation(TASK_ON_NIGHT["night/dns"], TASK_ON_NIGHT["night/wak"], vision),
        )
        if d < MIN_DNS_WAK:
            failures.append(
                f"DNS and WAK are only dE {d:.1f} apart under {vision} (floor {MIN_DNS_WAK}). "
                f"These are the two classes the model confuses most; a palette that merges them "
                f"hides the system's known weakness behind a colour choice."
            )

    if failures:
        print("FAIL  the palette does not meet its accessibility contract.\n")
        for f in failures:
            print(f"  - {f}")
        print(f"\n{len(failures)} problem(s). See docs/DESIGN_TOKENS.md.")
        return 1

    weakest_common = min(
        separation(colours[a], colours[b], v) for a, b, colours in pairs for v in COMMON_VISION
    )
    dns_wak = min(separation(TASK["task/dns"], TASK["task/wak"], v) for v in ALL_VISION)
    faintest_timeline = min(
        contrast(composite(colour, track, CONFIDENCE_OPACITY_FLOOR), track)
        for _, colour, track in drawn
    )
    print(
        f"OK  {len(everything)} colours clear WCAG AA on white text, {len(TEXT_PAIRS)} app-wide "
        f"text/background pairs clear WCAG AA (I6); weakest task pair is dE {weakest_common:.1f} "
        f"under common vision types; DNS/WAK never closer than dE {dns_wak:.1f}; faintest "
        f"timeline bout is {faintest_timeline:.2f}:1 against the track (WCAG 1.4.11 floor "
        f"{MIN_GRAPHICAL_CONTRAST}:1)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
