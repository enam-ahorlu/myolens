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
