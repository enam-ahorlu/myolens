/**
 * A look at a chosen file before it is sent, so a wrong one is refused in a second and not after a
 * full upload.
 *
 * Only the start of the file is read, and only faults the server is certain to refuse are reported
 * (backend/app/domain/montage.py and recording_checks.py). The server still checks everything. If
 * the file cannot be read here, nothing is reported and the server decides.
 */

import type { UploadKind } from "./api";
import { findLayout, type Layout } from "./importLayout";
import { CHANNELS } from "./montage";

const HEAD_BYTES = 256 * 1024;
const TAIL_BYTES = 4096;
/** The server's own ceiling, `max_upload_bytes` in backend/app/config.py. */
const MAX_BYTES = 160 * 1024 * 1024;
const RATE_HZ = 1920;
const MAX_SECONDS = 600;
/** Twice the server's tolerance, because the start of a file gives a rougher rate than all of it. */
const RATE_TOLERANCE = 0.02;
/** A longer step than this is a jump between two blocks, not a sampling step. */
const MAX_STEP_SECONDS = 0.01;

async function readHead(file: File): Promise<string> {
  const start = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (start[0] !== 0x1f || start[1] !== 0x8b) return file.slice(0, HEAD_BYTES).text();

  const reader = file.stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const decoder = new TextDecoder();
  let text = "";
  while (text.length < HEAD_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  void reader.cancel().catch(() => undefined);
  return text;
}

const cells = (line: string) => line.split(",").map((cell) => cell.trim().replace(/^"(.*)"$/, "$1"));

function headerProblems(columns: string[], kind: UploadKind): string[] {
  const problems: string[] = [];
  const labelled = columns.includes("label");
  if (kind === "session" && labelled) {
    return [
      "This file has a label column, so it looks like a calibration recording. Upload it on the calibration page, or remove that column.",
    ];
  }

  const channels = columns.filter((c) => c !== "Time" && !(kind === "calibration" && c === "label"));
  const missing = CHANNELS.filter((c) => !channels.includes(c));
  const unknown = channels.filter((c) => !CHANNELS.includes(c));
  if (missing.length === CHANNELS.length) {
    problems.push(
      "None of the nine muscle columns were found. The first row must hold the column names, separated by commas.",
    );
  } else {
    if (missing.length > 0) problems.push(`Missing columns: ${missing.join(", ")}.`);
    if (unknown.length > 0) problems.push(`Columns MyoLens does not know: ${unknown.join(", ")}.`);
    if (problems.length === 0 && channels.join() !== CHANNELS.join()) {
      problems.push(`The muscle columns must be in this order, once each: ${CHANNELS.join(", ")}.`);
    }
  }
  if (kind === "calibration" && !labelled) {
    problems.push(
      "There is no label column, so MyoLens cannot tell which movement is which. If this is a session, upload it on the session page.",
    );
  }
  return problems;
}

function rateProblem(times: number[]): string | null {
  const steps = times
    .slice(1)
    .map((time, i) => time - times[i])
    .filter((step) => step >= 0 && step <= MAX_STEP_SECONDS);
  // Too few to judge, or a clock the server is better placed to explain.
  if (steps.length < 200) return null;
  const mean = steps.reduce((sum, step) => sum + step, 0) / steps.length;
  if (mean <= 0) return null;
  const rate = 1 / mean;
  if (Math.abs(rate - RATE_HZ) <= RATE_TOLERANCE * RATE_HZ) return null;
  return `This was recorded at about ${Math.round(rate)} Hz, going by its Time column in seconds. MyoLens needs ${RATE_HZ} Hz.`;
}

/** What is wrong with the file, in words for the person who chose it. Empty when nothing is. */
export async function checkRecording(file: File, kind: UploadKind): Promise<string[]> {
  if (file.size === 0) return ["This file is empty."];
  if (file.size > MAX_BYTES) {
    return [`This file is larger than ${MAX_BYTES / 1024 / 1024} MB. Compress it as .gz, or split it.`];
  }
  try {
    const head = await readHead(file);
    if (head.startsWith("PK")) {
      return ["This is an Excel or zip file. Save it as CSV first, then choose that."];
    }
    const lines = head.replace(/^\uFEFF/, "").split(/\r?\n/);
    const columns = cells(lines[0]);
    const problems = headerProblems(columns, kind);
    const timeAt = columns.indexOf("Time");
    if (problems.length > 0 || timeAt < 0) return problems;

    // The last line may be cut off in the middle.
    const times = lines
      .slice(1, -1)
      .map((line) => Number.parseFloat(cells(line)[timeAt]))
      .filter(Number.isFinite);
    const rate = rateProblem(times);
    if (rate) return [rate];

    if (kind === "session" && !/\.gz$/i.test(file.name)) {
      const tail = (await file.slice(-TAIL_BYTES).text()).trimEnd().split(/\r?\n/).at(-1) ?? "";
      const seconds = Number.parseFloat(cells(tail)[timeAt]) - times[0];
      if (seconds > MAX_SECONDS + 1) {
        return [
          `This recording is ${(seconds / 60).toFixed(1)} minutes long. MyoLens takes up to ${MAX_SECONDS / 60}. Split it into shorter files.`,
        ];
      }
    }
    return [];
  } catch {
    return [];
  }
}

/**
 * The layout of a file that `checkRecording` cannot use as it is, if describing its columns would
 * make it usable. `null` when it would not: no table of numbers, or MyoLens's own columns with
 * some other fault.
 */
export async function layoutToDescribe(file: File): Promise<Layout | null> {
  if (file.size === 0 || file.size > MAX_BYTES) return null;
  try {
    const layout = findLayout(await readHead(file));
    if (!layout) return null;
    const names = layout.columns.map((c) => c.name);
    const own = names.filter((n) => n !== "Time" && n !== "label").join() === CHANNELS.join();
    if (!own || layout.skip_lines > 0 || layout.delimiter !== ",") return layout;
    const at = names.indexOf("Time");
    return at >= 0 && rateProblem(layout.rows.map((r) => Number.parseFloat(r[at])).filter(Number.isFinite))
      ? layout
      : null;
  } catch {
    return null;
  }
}
