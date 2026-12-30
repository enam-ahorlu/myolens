/**
 * The segmentation timeline (E1, SRS §4.2 E1): bouts coloured by task, confidence encoded as
 * opacity, flagged bouts visually marked.
 *
 * Deliberately a *supplement* to the bout table below it, not a replacement -- the same
 * discipline `TaskBadge` documents ("colour is the fast path, not the only path"). The
 * sortable/actionable review list is the table, not this.
 *
 * **Accessibility.** The track was previously `role="img"` with a single label, which collapses
 * it to a leaf in the accessibility tree and discards every child's `aria-label` -- so the
 * per-bout labels below were unreachable, and the docstring's claim that they carried the same
 * information to a non-sighted reader was false. It is a list, because that is what it is: an
 * ordered set of bouts. Each segment is a `listitem` carrying its own accessible name.
 *
 * Clicking a segment finds its row in the table. The buttons are kept out of the tab order on
 * purpose: focusing a row already highlights its bout, so forty more tab stops ahead of the table
 * would give a keyboard user nothing new.
 *
 * Bounded by bout count, not window count: even a 10-minute, 4800-window session produces on
 * the order of tens of bouts (D6/D7 merge adjacent same-label windows first), so this renders a
 * few dozen DOM nodes, never thousands -- the "without lag" half of E1's acceptance criterion.
 */

import type { BoutOut } from "../lib/api";
import { flagText } from "../lib/review";
import { TASKS, TASK_COLOUR_VAR, TASK_LABEL, confidenceOpacity, isTask } from "../lib/tasks";
import { TaskBadge } from "./TaskBadge";

/** Segments narrower than this share of the recording have no room for their task code. */
const MIN_LABEL_PCT = 4;

function fmtSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

export function SessionTimeline({
  bouts: unordered,
  activeBoutId = null,
  onSelect,
}: {
  bouts: BoutOut[];
  activeBoutId?: string | null;
  onSelect?: (boutId: string) => void;
}) {
  // The table's order is by certainty; a timeline read aloud should follow the recording.
  const bouts = [...unordered].sort((a, b) => a.start_ms - b.start_ms);
  if (bouts.length === 0) return null;

  const durationMs = Math.max(...bouts.map((b) => b.end_ms));
  if (durationMs <= 0) return null;

  return (
    <div className="time-row">
      <span className="time-row__label">movement</span>
      <ol className="timeline-track" aria-label="Segmentation timeline, in recording order">
        {bouts.map((bout) => {
          const leftPct = (bout.start_ms / durationMs) * 100;
          const widthPct = Math.max(((bout.end_ms - bout.start_ms) / durationMs) * 100, 0.15);
          const label = isTask(bout.task) ? TASK_LABEL[bout.task] : bout.task;
          const confidencePct = Math.round(bout.mean_confidence * 100);
          const title = bout.excluded
            ? `${label}, ${fmtSeconds(bout.start_ms)}-${fmtSeconds(bout.end_ms)}, excluded (${bout.exclusion_reason ?? "excluded"})`
            : `${label}, ${fmtSeconds(bout.start_ms)}-${fmtSeconds(bout.end_ms)}, ${confidencePct}% confidence` +
              (bout.flagged ? `, flagged: ${flagText(bout.flag_reasons)}` : "");

          return (
            <li
              key={bout.id}
              className={`timeline-bout${bout.flagged && !bout.excluded ? " timeline-bout--flagged" : ""}${bout.excluded ? " timeline-bout--excluded" : ""}${bout.id === activeBoutId ? " timeline-bout--active" : ""}`}
              title={title}
              aria-label={title}
              style={{
                left: `${leftPct}%`,
                width: `${widthPct}%`,
                backgroundColor: isTask(bout.task) ? TASK_COLOUR_VAR[bout.task] : "var(--border-strong)",
                opacity: bout.excluded ? undefined : confidenceOpacity(bout.mean_confidence),
              }}
            >
              {onSelect && (
                <button
                  type="button"
                  className="timeline-bout__hit"
                  tabIndex={-1}
                  aria-label={`Find in table: ${title}`}
                  onClick={() => onSelect(bout.id)}
                />
              )}
            </li>
          );
        })}
      </ol>
      {/* Under the blocks, not on them: a faint block does not give white text enough contrast. */}
      <span />
      <div className="timeline-codes" aria-hidden="true">
        {bouts.map((bout) => {
          const widthPct = ((bout.end_ms - bout.start_ms) / durationMs) * 100;
          return (
            widthPct >= MIN_LABEL_PCT && (
              <span
                key={bout.id}
                style={{ left: `${(bout.start_ms / durationMs) * 100}%`, width: `${widthPct}%` }}
              >
                {bout.excluded ? "excluded" : bout.task}
              </span>
            )
          );
        })}
      </div>
    </div>
  );
}

export function TimelineLegend() {
  return (
    <div className="timeline-legend">
      {TASKS.map((task) => (
        <span key={task} className="timeline-legend__task">
          <TaskBadge task={task} abbreviated /> {TASK_LABEL[task]}
        </span>
      ))}
      <span className="muted">
        Fainter = less certain &middot;{" "}
        <span className="timeline-legend__flag" aria-hidden="true" /> marked = flagged for review
        &middot; hatched = excluded
      </span>
    </div>
  );
}
