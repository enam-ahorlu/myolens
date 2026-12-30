/** Pure helpers for the bout review table. */

import type { BoutOut } from "./api";
import { byReviewPriority } from "./tasks";

/** Windows start every 125 ms (240 samples at 1920 Hz). Mirrors `windowing.py`. */
export const STEP_MS = 125;

const FLAG_LABEL: Record<string, string> = {
  narrow_lead: "Close call between two movements",
  // Sessions segmented before ADR-008 carry the two older codes.
  low_confidence: "Low confidence",
  dns_wak_margin: "Stair descent or walking?",
};

/** Words for the backend's flag codes. An unknown code is shown as it is, never hidden. */
export function flagText(reasons: string[]): string {
  return reasons.map((reason) => FLAG_LABEL[reason] ?? reason).join(", ") || "Flagged";
}

/** The bouts this one can merge with: touching it, same task, not excluded. */
export function mergeCandidates(bout: BoutOut, bouts: BoutOut[]): BoutOut[] {
  return bouts.filter(
    (other) =>
      other.id !== bout.id &&
      !other.excluded &&
      other.task === bout.task &&
      (other.end_window === bout.start_window || other.start_window === bout.end_window),
  );
}

/** Convert a time in seconds to the nearest window that leaves both halves non-empty. */
export function splitWindow(bout: BoutOut, seconds: number): number {
  const nearest = Math.round((seconds * 1000) / STEP_MS);
  return Math.min(Math.max(nearest, bout.start_window + 1), bout.end_window - 1);
}

/** The split time to offer: the time picked on the signals if it falls in this bout, or its middle. */
export function suggestedSplit(bout: BoutOut, pickedMs: number | null): number {
  if (pickedMs == null || boutAt([bout], pickedMs) === null) return midpointSeconds(bout);
  return (splitWindow(bout, pickedMs / 1000) * STEP_MS) / 1000;
}

/** The bout at a point in time. Neighbours overlap by part of a window, so the later start wins. */
export function boutAt(bouts: BoutOut[], ms: number): BoutOut | null {
  return bouts
    .filter((b) => b.start_ms <= ms && ms <= b.end_ms)
    .reduce<BoutOut | null>((best, b) => (best && best.start_ms > b.start_ms ? best : b), null);
}

/** Whole-second marks for the time axis, at most about ten of them. */
export function axisTicks(durationMs: number): number[] {
  const seconds = durationMs / 1000;
  const step = [1, 2, 5, 10, 15, 30, 60, 120].find((s) => seconds / s <= 10) ?? 300;
  return Array.from({ length: Math.floor(seconds / step) + 1 }, (_, i) => i * step);
}

/** The middle of the bout, in seconds: the split point offered first. */
export function midpointSeconds(bout: BoutOut): number {
  return (Math.floor((bout.start_window + bout.end_window) / 2) * STEP_MS) / 1000;
}

/**
 * Least-certain first (E2), by the one definition of review priority in `tasks.ts`. Excluded bouts
 * have nothing left to review, so they go last, in time order.
 */
export function applyReviewOrder(bouts: BoutOut[]): BoutOut[] {
  const excluded = bouts.filter((b) => b.excluded).sort((a, b) => a.start_ms - b.start_ms);
  const active = bouts.filter((b) => !b.excluded);
  const prioritized = byReviewPriority(
    active.map((bout) => ({ bout, meanConfidence: bout.mean_confidence, flags: bout.flag_reasons })),
  ).map((entry) => entry.bout);
  return [...prioritized, ...excluded];
}
