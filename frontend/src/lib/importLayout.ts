/**
 * Describing an export that is not in MyoLens's own layout (ADR-013).
 *
 * This finds where the table starts and how it is written. Which column holds which muscle is only
 * ever said by the person, or carried over from what they said about an identical table. A wrong
 * guess there would give results that look right and are not.
 */

import type { ImportFormat, UploadKind } from "./api";
import { CHANNELS } from "./montage";

/** Tested range, as `MIN_RATE_HZ` and `MAX_RATE_HZ` in backend/app/domain/import_format.py. */
export const RATES = { min: 1500, max: 4000 };

export interface LayoutColumn {
  index: number;
  name: string;
  /** The first value, to help tell columns apart. */
  sample: string;
  numeric: boolean;
}

export interface Layout {
  skip_lines: number;
  delimiter: ImportFormat["delimiter"];
  decimal: ImportFormat["decimal"];
  columns: LayoutColumn[];
  rows: string[][];
}

/** What the person has said so far. Column choices are positions; an empty text is no choice yet. */
export interface Answers {
  muscles: (number | "")[];
  time: number | "none" | "";
  time_unit: "s" | "ms";
  rate_hz: string;
  unit: ImportFormat["unit"] | "";
  label: number | "";
}

function split(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') {
        cell += c;
        i += 1;
      } else quoted = !quoted;
    } else if (c === delimiter && !quoted) {
      cells.push(cell.trim());
      cell = "";
    } else cell += c;
  }
  return [...cells, cell.trim()];
}

const number = (cell: string, decimal: string) =>
  cell === "" ? Number.NaN : Number(decimal === "," ? cell.replace(",", ".") : cell);

/** The first line followed by rows of numbers, or `null` if the file holds no such table. */
export function findLayout(head: string): Layout | null {
  // The last line may be cut off in the middle.
  const lines = head.replace(/^\uFEFF/, "").split(/\r?\n/).slice(0, -1);
  for (const [delimiter, decimal] of [
    ["\t", "."],
    ["\t", ","],
    [";", "."],
    [";", ","],
    [",", "."],
  ] as const) {
    for (let at = 0; at < Math.min(lines.length - 3, 500); at += 1) {
      const names = split(lines[at], delimiter);
      if (names.length < 9) continue;
      const numbers = (line: string) =>
        split(line, delimiter).filter((c) => Number.isFinite(number(c, decimal))).length;
      // Headings are words; the rows under them are mostly numbers.
      if (numbers(lines[at]) > names.length / 2) break;
      if (![1, 2, 3].every((n) => numbers(lines[at + n]) >= 9)) continue;

      const rows = lines.slice(at + 1).map((line) => split(line, delimiter));
      return {
        skip_lines: at,
        delimiter,
        decimal,
        rows,
        columns: names.map((name, index) => ({
          index,
          name,
          sample: rows[0][index] ?? "",
          numeric: rows.slice(0, 20).some((r) => Number.isFinite(number(r[index] ?? "", decimal))),
        })),
      };
    }
  }
  return null;
}

/** Samples a second according to a column of times, or `null` if it does not hold times. */
export function rateOf(layout: Layout, column: number, unit: "s" | "ms"): number | null {
  const times = layout.rows.map((r) => number(r[column] ?? "", layout.decimal)).filter(Number.isFinite);
  const steps = times.slice(1).map((t, i) => t - times[i]);
  if (steps.length < 2 || steps.some((s) => s < 0)) return null;
  const mean = (times[times.length - 1] - times[0]) / steps.length;
  return mean > 0 ? (unit === "ms" ? 1000 : 1) / mean : null;
}

/** The same for two files exactly when one description fits both. */
export const layoutKey = (layout: Layout, kind: UploadKind) =>
  `myolens.layout.${kind}.${JSON.stringify([layout.delimiter, layout.decimal, layout.columns.map((c) => c.name)])}`;

/** The answers to start from, and whether they come from the last file with these columns. */
export function startingAnswers(layout: Layout, kind: UploadKind): { answers: Answers; kept: boolean } {
  try {
    const kept = localStorage.getItem(layoutKey(layout, kind));
    if (kept) return { answers: JSON.parse(kept) as Answers, kept: true };
  } catch {
    // Storage is switched off. Every file is then described afresh.
  }
  const named = (name: string) => layout.columns.find((c) => c.name === name)?.index ?? "";
  // The rate is shown beside this choice, so a wrong one is plain to see.
  const time = layout.columns.find((c) => c.numeric && /^(time|x ?[[(]m?s[\])])/i.test(c.name));
  return {
    kept: false,
    answers: {
      muscles: CHANNELS.map(named),
      time: time?.index ?? "",
      time_unit: time && /[[(]ms[\])]/i.test(time.name) ? "ms" : "s",
      rate_hz: "",
      unit: "",
      label: kind === "calibration" ? named("label") : "",
    },
  };
}

export function keepAnswers(layout: Layout, kind: UploadKind, answers: Answers): void {
  try {
    localStorage.setItem(layoutKey(layout, kind), JSON.stringify(answers));
  } catch {
    // As above.
  }
}

/** The finished description, or what is still missing or wrong. */
export function describe(
  layout: Layout,
  kind: UploadKind,
  answers: Answers,
): { format: ImportFormat } | { missing: string } {
  const column = (index: number) => ({ index, name: layout.columns[index].name });
  const muscles = answers.muscles.filter((m) => m !== "");
  if (muscles.length < CHANNELS.length) {
    return { missing: `Choose a column for each muscle (${CHANNELS.length - muscles.length} to go).` };
  }
  const label = kind === "calibration" ? answers.label : "";
  const used = [...muscles, answers.time, label].filter((c) => typeof c === "number");
  const twice = used.find((c, i) => used.indexOf(c) !== i);
  if (twice !== undefined) {
    return { missing: `Column ${twice + 1} (${layout.columns[twice].name}) is chosen twice.` };
  }
  if (answers.time === "") return { missing: "Say which column holds the time." };
  const rate =
    answers.time === "none" ? Number(answers.rate_hz) : rateOf(layout, answers.time, answers.time_unit);
  if (answers.time === "none" && !answers.rate_hz) return { missing: "Give the samples per second." };
  if (rate === null) return { missing: "That column does not hold times that increase." };
  // The start of a file gives a slightly rougher rate than all of it. The server has the last word.
  if (!(rate >= RATES.min * 0.98 && rate <= RATES.max * 1.02)) {
    return {
      missing:
        `That gives ${Math.round(rate)} samples a second. MyoLens takes ${RATES.min} to ${RATES.max}.` +
        (answers.time === "none" ? "" : " Check the time column and its unit."),
    };
  }
  if (!answers.unit) return { missing: "Say which unit the signals are in." };
  if (kind === "calibration" && label === "") {
    return { missing: "Say which column names the movement." };
  }
  return {
    format: {
      skip_lines: layout.skip_lines,
      delimiter: layout.delimiter,
      decimal: layout.decimal,
      unit: answers.unit,
      muscles: muscles.map(column),
      time: answers.time === "none" ? null : column(answers.time),
      time_unit: answers.time_unit,
      rate_hz: answers.time === "none" ? rate : null,
      label: label === "" ? null : column(label),
    },
  };
}
