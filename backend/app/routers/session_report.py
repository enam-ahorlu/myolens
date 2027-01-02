"""Rendering the PDF export (G1, SRS §4.2 G).

This is presentation code, not domain logic: it formats numbers ``routers.sessions`` has already
computed and gated (via ``_load_or_compute_metrics``) into a document. It lives next to the
router rather than under ``app/domain`` for that reason -- there is no algorithm here that a
test would want to exercise independent of the response models it's built from.
"""

from __future__ import annotations

from datetime import UTC, datetime
from decimal import ROUND_HALF_UP, Decimal
from io import BytesIO
from pathlib import Path
from typing import TYPE_CHECKING

from reportlab.graphics.shapes import Drawing, Rect, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

if TYPE_CHECKING:
    from app.domain.bouts import Bout
    from app.domain.calibration_record import CalibrationRecord
    from app.domain.sessions import Session
    from app.routers.sessions import SessionMetricsOut

#: Verbatim copy of ``frontend/src/components/IntendedUseBanner.tsx``'s text. F3 requires the
#: same statement on every screen *and* in the export -- kept in sync by hand, since the two
#: codebases don't share a string table. If one changes, change both.
INTENDED_USE_STATEMENT = (
    "Not a medical device. MyoLens proposes a segmentation for a clinician to review and "
    "correct. It is not for diagnosis, treatment, or clinical decision-making. The model was "
    "developed on healthy adults only and has not been validated on any clinical population. "
    "Strengths are shares of this participant's own peak and are not comparable across sessions."
)


#: The colours of ``frontend/src/styles/tokens.css``, so the page and the screen look like one
#: product. Kept in step by hand, like the statement above.
INK = colors.HexColor("#0B1A20")
BRAND = colors.HexColor("#0E5566")
TEXT = colors.HexColor("#0B1A20")
TEXT_SECONDARY = colors.HexColor("#56616A")
LINE = colors.HexColor("#DFE4E3")
SUBTLE = colors.HexColor("#EDF0EF")
EXCLUDED = colors.HexColor("#AAB4B5")
WARN = colors.HexColor("#B45309")
WARN_TINT = colors.HexColor("#FFFAEB")

NIGHT_SOFT = colors.HexColor("#A9BBC0")
CHAMPAGNE = colors.HexColor("#C9B483")

#: Newsreader, the serif of the app's titles, at one weight (SIL Open Font Licence, beside it).
DISPLAY = "Newsreader"
pdfmetrics.registerFont(
    TTFont(DISPLAY, Path(__file__).parent.parent / "assets" / "Newsreader-Display.ttf")
)

MOVEMENTS = {
    "DNS": ("Stair descent", colors.HexColor("#A5451F")),
    "STDUP": ("Sit to stand", colors.HexColor("#6A2464")),
    "UPS": ("Stair ascent", colors.HexColor("#0F5F55")),
    "WAK": ("Level walking", colors.HexColor("#2B57B8")),
}

MARGIN = 18 * mm
WIDTH = A4[0] - 2 * MARGIN
HEADER = 36 * mm
#: The results table: the movement, four short figures, and two co-contraction figures.
RESULT_COLUMNS = (0.18, 0.09, 0.13, 0.13, 0.13, 0.17, 0.17)

BODY = ParagraphStyle("Body", fontName="Helvetica", fontSize=9, leading=13, textColor=TEXT)
NOTE = ParagraphStyle("Note", parent=BODY, fontSize=8, leading=11, textColor=TEXT_SECONDARY)
HEADING = ParagraphStyle(
    "Heading",
    parent=BODY,
    fontName=DISPLAY,
    fontSize=15,
    leading=18,
    textColor=INK,
    spaceBefore=14,
    spaceAfter=6,
)
NOTICE = ParagraphStyle(
    "Notice",
    parent=BODY,
    fontSize=8.5,
    leading=12,
    borderColor=WARN,
    borderWidth=0.75,
    borderPadding=7,
    borderRadius=4,
    backColor=WARN_TINT,
)

OWN_PEAK = (
    "<b>% of own peak</b> is a muscle's signal as a share of its highest level in this recording, "
    "because there was no calibration. It says how a muscle's work differs between movements here, "
    "and nothing about another session. "
)
PERCENT_CAL = (
    "<b>%CAL</b> is a muscle's signal as a share of its own peak in this person's calibration. "
    "Compare it within this session only. "
)
WITHHELD = (
    "<b>Not shown</b>: without a calibration, this figure needs a recording that holds all four "
    "movements. Ankle co-contraction is also shown when the recording holds only level walking."
)
UNFAMILIAR = (
    "The signal differs from the recordings the models learned from, so the movements found here "
    "may be wrong more often than usual."
)
EXPLANATIONS = (
    "<b>Time active</b> is the share of windows above 15% of "
    "that peak. <b>Co-contraction</b> runs from 0 (only one side works) to 100 (both equally): at "
    "the knee, rectus femoris and vastus medialis against semimembranosus; at the ankle, tibialis "
    "anterior against gastrocnemius and soleus. Windows where both sides rest are left out, and "
    "the count shows how many remained. <b>Model confidence</b> is from before any correction, and "
    "is not the chance of being right."
)


def _fmt(value: float | None, decimals: int = 1) -> str:
    """A missing metric (a dead calibration channel, or a null CCI) prints as "none", never as a
    blank cell or a stray "None" -- G1's "every field populated" means every field has *something*
    legible in it, including an explicit statement that a value doesn't exist."""
    if value is None:
        return "none"
    # Halves round up, as they do on screen. Python's own formatting rounds 6.25 down to 6.2.
    exact = Decimal(value).quantize(Decimal(1).scaleb(-decimals), rounding=ROUND_HALF_UP)
    return f"{exact}"


def _cci_cell(cci: object) -> str:
    value = cci.value  # type: ignore[attr-defined]
    windows_used = cci.windows_used  # type: ignore[attr-defined]
    windows_total = cci.windows_total  # type: ignore[attr-defined]
    if cci.withheld:  # type: ignore[attr-defined]
        return "Not shown"
    return f"{_fmt(value)}\n{windows_used} of {windows_total} windows"


def _movement(task: str) -> tuple[str, colors.Color]:
    return MOVEMENTS.get(task, (task, EXCLUDED))


def _timeline(bouts: list[Bout], duration_ms: float) -> Drawing:
    """The approved movements in order, the same strip the review screen shows."""
    drawing = Drawing(WIDTH, 12 * mm)
    drawing.add(Rect(0, 5 * mm, WIDTH, 7 * mm, fillColor=SUBTLE, strokeColor=None))
    for bout in bouts:
        left = WIDTH * bout.start_ms / duration_ms
        drawing.add(
            Rect(
                left,
                5 * mm,
                WIDTH * (min(bout.end_ms, duration_ms) - bout.start_ms) / duration_ms,
                7 * mm,
                fillColor=EXCLUDED if bout.excluded else _movement(bout.task)[1],
                strokeColor=colors.white,
                strokeWidth=0.5,
            )
        )
    for share, anchor in ((0.0, "start"), (0.5, "middle"), (1.0, "end")):
        drawing.add(
            String(
                WIDTH * share,
                1 * mm,
                f"{duration_ms * share / 1000:.1f} s",
                fontName="Helvetica",
                fontSize=8,
                fillColor=TEXT_SECONDARY,
                textAnchor=anchor,
            )
        )
    return drawing


def _facts(rows: list[list[str]]) -> Table:
    """Names on the left, values on the right. Plain strings, so no value is read as markup."""
    table = Table(rows, colWidths=[45 * mm, WIDTH - 45 * mm])
    table.setStyle(
        TableStyle(
            [
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("TEXTCOLOR", (0, 0), (0, -1), TEXT_SECONDARY),
                ("TEXTCOLOR", (1, 0), (1, -1), TEXT),
                ("LEFTPADDING", (0, 0), (0, -1), 0),
                ("LINEBELOW", (0, 0), (-1, -1), 0.4, LINE),
            ]
        )
    )
    return table


def _figures(rows: list[list[str]], widths: list[float], extra: list[tuple] | None = None) -> Table:
    """A table of numbers: right-aligned, under headings that repeat on a new page."""
    table = Table(rows, colWidths=widths, repeatRows=1)
    table.setStyle(
        TableStyle(
            [
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("LEADING", (0, 0), (-1, -1), 10.5),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("ALIGN", (1, 0), (-1, -1), "RIGHT"),
                ("BACKGROUND", (0, 0), (-1, 0), SUBTLE),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("TEXTCOLOR", (0, 0), (-1, -1), TEXT),
                ("LINEBELOW", (0, 0), (-1, -1), 0.4, LINE),
                *(extra or []),
            ]
        )
    )
    return table


def _mark(canvas, left: float, top: float) -> None:
    """The app's mark, a lens over a signal, from ``frontend/public/favicon.svg``."""
    canvas.saveState()
    canvas.translate(left, top)
    canvas.scale(0.5, -0.5)
    canvas.setLineCap(1)
    canvas.setLineJoin(1)
    canvas.setStrokeColor(CHAMPAGNE)
    canvas.setLineWidth(2.6)
    canvas.circle(14, 14, 11)
    canvas.setLineWidth(3.8)
    canvas.line(22.4, 22.4, 28.8, 28.8)
    canvas.setLineWidth(2.2)
    signal = canvas.beginPath()
    signal.moveTo(6.5, 14.5)
    for x, y in ((9.5, 14.5), (11.5, 9), (14.9, 19.5), (17.5, 12), (18.7, 14.5), (21.5, 14.5)):
        signal.lineTo(x, y)
    canvas.drawPath(signal)
    canvas.restoreState()


def _page_furniture(participant_code: str, generated: str):
    """The heading of the first page, and a foot on every one."""

    def foot(canvas, doc) -> None:
        canvas.setFont("Helvetica", 8)
        canvas.setFillColor(TEXT_SECONDARY)
        canvas.drawString(MARGIN, 10 * mm, "MyoLens. Not a medical device.")
        canvas.drawRightString(A4[0] - MARGIN, 10 * mm, f"Page {doc.page}")

    def first(canvas, doc) -> None:
        canvas.setFillColor(INK)
        canvas.rect(0, A4[1] - HEADER, A4[0], HEADER, stroke=0, fill=1)
        title, line = A4[1] - 20 * mm, A4[1] - 28 * mm
        canvas.setFillColor(colors.white)
        canvas.setFont(DISPLAY, 28)
        canvas.drawString(MARGIN, title, "Session report")
        canvas.setFont("Helvetica-Bold", 11)
        canvas.drawRightString(A4[0] - MARGIN, title, "MyoLens")
        width = canvas.stringWidth("MyoLens", "Helvetica-Bold", 11)
        _mark(canvas, A4[0] - MARGIN - width - 22, title + 11)
        canvas.setFillColor(NIGHT_SOFT)
        canvas.setFont("Helvetica", 10)
        canvas.drawString(MARGIN, line, f"Participant {participant_code}")
        canvas.drawRightString(A4[0] - MARGIN, line, generated)
        foot(canvas, doc)

    return first, foot


def render_session_report_pdf(
    *,
    participant_code: str,
    session: Session,
    calibration: CalibrationRecord | None,
    bouts: list[Bout],
    metrics: SessionMetricsOut,
) -> bytes:
    """G1: participant code, session metadata, segmentation summary, metric tables, model
    version and artefact hash, calibration version, and the intended-use statement -- every
    field the requirement names, in one document."""
    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        topMargin=MARGIN,
        bottomMargin=MARGIN,
        # The frame pads its content by 6 points, so the content itself starts at MARGIN.
        leftMargin=MARGIN - 6,
        rightMargin=MARGIN - 6,
        title=f"MyoLens session report: {session.id}",
    )

    excluded_count = sum(1 for b in bouts if b.excluded)
    story: list[object] = [
        Spacer(1, HEADER - MARGIN + 8 * mm),
        Paragraph(INTENDED_USE_STATEMENT, NOTICE),
        Spacer(1, 8),
        Paragraph("Session", HEADING),
        _facts(
            [
                ["Participant code", participant_code],
                ["Uploaded", session.created_at.strftime("%d %b %Y, %H:%M UTC")],
                [
                    "Length",
                    f"{session.duration_seconds:.1f} s ({session.sample_count:,} samples)",
                ],
                ["Status", session.status.value.capitalize()],
                [
                    "Movements found",
                    f"{len(bouts)} bouts, {excluded_count} excluded, "
                    f"{metrics.flagged_count} flagged for review",
                ],
            ]
        ),
        Paragraph("Movements over time", HEADING),
        _timeline(bouts, session.duration_seconds * 1000.0),
    ]
    if excluded_count:
        story.append(Paragraph("Grey parts were excluded, and no result uses them.", NOTE))

    story.append(Paragraph("Results", HEADING))
    if not metrics.tasks:
        story.append(Paragraph("Every bout in this session is excluded, so there are none.", BODY))
    else:
        names = [_movement(task.task) for task in metrics.tasks]
        rows = [
            [
                "Movement",
                "Bouts",
                "Total time",
                "Model\nconfidence",
                "Correction\nrate",
                "Co-contraction,\nknee",
                "Co-contraction,\nankle",
            ]
        ]
        for (name, _), task in zip(names, metrics.tasks, strict=True):
            rows.append(
                [
                    name,
                    str(task.bout_count),
                    f"{_fmt(task.bout_duration_total_s)} s",
                    f"{_fmt(task.model_confidence_mean * 100, 0)}%",
                    f"{_fmt(task.correction_rate_pct)}%",
                    _cci_cell(task.cci_knee),
                    _cci_cell(task.cci_ankle),
                ]
            )
        # The movement's own colour, as on screen, always beside its name.
        marks = [
            ("LINEBEFORE", (0, row), (0, row), 4, colour)
            for row, (_, colour) in enumerate(names, start=1)
        ]
        story += [
            _figures(rows, [share * WIDTH for share in RESULT_COLUMNS], marks),
            Spacer(1, 6),
            Paragraph((PERCENT_CAL if calibration else OWN_PEAK) + EXPLANATIONS, NOTE),
        ]
        withheld = [t for t in metrics.tasks if t.cci_knee.withheld or t.cci_ankle.withheld]
        if withheld:
            story += [Spacer(1, 4), Paragraph(WITHHELD, NOTE)]
        if session.signal_check == "unfamiliar":
            story += [Spacer(1, 4), Paragraph(UNFAMILIAR, NOTICE)]
        unit = "%CAL" if calibration else "% of own peak"

        columns = [50 * mm] + [(WIDTH - 50 * mm) / len(names)] * len(names)
        for title, field in (
            (f"Mean strength of each muscle, {unit}", "amp_mean"),
            (f"Peak strength of each muscle, {unit}", "amp_peak"),
            ("Time each muscle was active, %", "duty_cycle"),
        ):
            if field == "duty_cycle" and any(task.cci_knee.withheld for task in metrics.tasks):
                continue  # withheld together with knee co-contraction
            values = [getattr(task, field) for task in metrics.tasks]
            rows = [["Muscle", *(name for name, _ in names)]]
            rows += [
                [channel.removeprefix("sEMG: "), *(_fmt(column[index]) for column in values)]
                for index, channel in enumerate(metrics.channels)
            ]
            story.append(KeepTogether([Paragraph(title, HEADING), _figures(rows, columns)]))

    story.append(
        KeepTogether(
            [
                Paragraph("How it was made", HEADING),
                _facts(
                    [
                        ["Session ID", session.id],
                        ["Model version", session.model_version or "none"],
                        ["Model hash", session.model_hash or "none"],
                        [
                            "Calibration",
                            f"Version {session.calibration_version}, "
                            f"{calibration.difficulty_band} difficulty"
                            if calibration
                            else "None. Each muscle is measured against its own peak here",
                        ],
                        ["Learned from", f"{len(session.learned_from)} earlier checked recordings"],
                        *([["Recording code", session.code]] if session.code else []),
                        [
                            "Recording file",
                            "In MyoLens's own layout"
                            if session.import_format is None
                            else "An equipment export, converted",
                        ],
                    ]
                ),
            ]
        )
    )

    generated = f"Generated {datetime.now(UTC).strftime('%d %b %Y, %H:%M UTC')}"
    first, later = _page_furniture(participant_code, generated)
    doc.build(story, onFirstPage=first, onLaterPages=later)
    return buffer.getvalue()
