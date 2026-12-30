/** One bout in the review table, with the corrections an operator can apply to it (E3-E6). */

import { useEffect, useRef, useState } from "react";
import type { BoutOut, ExclusionReason } from "../lib/api";
import { STEP_MS, flagText, mergeCandidates, splitWindow, suggestedSplit } from "../lib/review";
import { TASKS, TASK_LABEL, isTask } from "../lib/tasks";
import { StatusChip } from "./StatusChip";
import { TaskBadge } from "./TaskBadge";

const EXCLUSION_REASONS: ExclusionReason[] = ["artefact", "transition", "unobserved"];

export type ReviewOp = "relabel" | "split" | "merge" | "exclude";

export function BoutRow({
  bout,
  allBouts,
  calibratedTasks,
  locked,
  onCorrect,
  onActivate,
  active,
  pickedMs,
  focusRequest,
}: {
  bout: BoutOut;
  allBouts: BoutOut[];
  calibratedTasks: string[];
  locked: boolean;
  onCorrect: (boutId: string, op: ReviewOp, value: string) => void;
  onActivate: (boutId: string) => void;
  active: boolean;
  /** A time clicked on the signals, offered as the split point when it falls in this bout. */
  pickedMs: number | null;
  /** Changes each time the timeline or the signals ask for this row; `null` when they have not. */
  focusRequest: number | null;
}) {
  const [op, setOp] = useState<ReviewOp>("relabel");
  // `null` means the default for the chosen action. An empty string is a cleared split time.
  const [value, setValue] = useState<string | null>(null);
  const row = useRef<HTMLTableRowElement>(null);

  // A newly picked time replaces a typed one.
  const [seenPick, setSeenPick] = useState(pickedMs);
  if (pickedMs !== seenPick) {
    setSeenPick(pickedMs);
    if (op === "split") setValue(null);
  }

  useEffect(() => {
    if (focusRequest == null) return;
    row.current?.querySelector("select")?.focus({ preventScroll: true });
    row.current?.scrollIntoView?.({ block: "nearest" });
  }, [focusRequest]);

  // Only what the backend would accept. Offering the rest turned a menu into a guessing game.
  const neighbours = mergeCandidates(bout, allBouts);
  const relabelTasks = TASKS.filter((t) => t !== bout.task && calibratedTasks.includes(t));
  const splittable = bout.window_count > 1;

  function currentDefault(nextOp: ReviewOp): string {
    if (nextOp === "relabel") return relabelTasks[0] ?? "";
    if (nextOp === "split") return splittable ? String(suggestedSplit(bout, pickedMs)) : "";
    if (nextOp === "exclude") return EXCLUSION_REASONS[0];
    if (nextOp === "merge") return neighbours[0]?.id ?? "";
    return "";
  }

  const chosen = value ?? currentDefault(op);

  return (
    <tr
      ref={row}
      className={active ? "bout-row bout-row--active" : "bout-row"}
      aria-label={`Bout ${bout.id}`}
      onMouseEnter={() => onActivate(bout.id)}
      onFocus={() => onActivate(bout.id)}
    >
      <td>{isTask(bout.task) ? <TaskBadge task={bout.task} abbreviated /> : bout.task}</td>
      <td>{(bout.start_ms / 1000).toFixed(2)}s</td>
      <td>{(bout.end_ms / 1000).toFixed(2)}s</td>
      <td>{bout.window_count}</td>
      <td>{(bout.mean_confidence * 100).toFixed(0)}%</td>
      <td>
        {bout.excluded ? (
          <StatusChip tone="excluded" label={bout.exclusion_reason ?? "Excluded"} />
        ) : bout.flagged ? (
          <StatusChip tone="advisory" label={flagText(bout.flag_reasons)} />
        ) : locked ? (
          <StatusChip tone="verified" label="Approved" />
        ) : (
          // Not "Verified": nobody has checked this bout yet, the model just raised no flag.
          <span className="muted">No flag</span>
        )}
        {bout.corrected && <span className="muted"> (corrected)</span>}
      </td>
      {!locked && (
        <td>
          {!bout.excluded && (
            <div className="row">
              <label htmlFor={`op-${bout.id}`} className="visually-hidden">
                Action for bout {bout.id}
              </label>
              <select
                id={`op-${bout.id}`}
                value={op}
                onChange={(event) => {
                  setOp(event.target.value as ReviewOp);
                  setValue(null);
                }}
              >
                <option value="relabel">Relabel</option>
                <option value="split">Split</option>
                <option value="merge">Merge</option>
                <option value="exclude">Exclude</option>
              </select>

              {op === "relabel" && (
                <select
                  aria-label={`Relabel task for bout ${bout.id}`}
                  value={chosen}
                  onChange={(event) => setValue(event.target.value)}
                  disabled={relabelTasks.length === 0}
                >
                  {relabelTasks.length === 0 && <option value="">no other calibrated task</option>}
                  {relabelTasks.map((task) => (
                    <option key={task} value={task}>
                      {TASK_LABEL[task]}
                    </option>
                  ))}
                </select>
              )}

              {op === "split" && (
                <input
                  aria-label={`Split time in seconds for bout ${bout.id}`}
                  type="number"
                  min={((bout.start_window + 1) * STEP_MS) / 1000}
                  max={((bout.end_window - 1) * STEP_MS) / 1000}
                  step={STEP_MS / 1000}
                  value={chosen}
                  disabled={!splittable}
                  onChange={(event) => setValue(event.target.value)}
                  placeholder="seconds"
                />
              )}

              {op === "merge" && (
                <select
                  aria-label={`Merge with neighbour bout ${bout.id}`}
                  value={chosen}
                  onChange={(event) => setValue(event.target.value)}
                  disabled={neighbours.length === 0}
                >
                  {neighbours.length === 0 && <option value="">no touching bout of this task</option>}
                  {neighbours.map((n) => (
                    <option key={n.id} value={n.id}>
                      {isTask(n.task) ? TASK_LABEL[n.task] : n.task} at {(n.start_ms / 1000).toFixed(2)}s
                    </option>
                  ))}
                </select>
              )}

              {op === "exclude" && (
                <select
                  aria-label={`Exclusion reason for bout ${bout.id}`}
                  value={chosen}
                  onChange={(event) => setValue(event.target.value)}
                >
                  {EXCLUSION_REASONS.map((reason) => (
                    <option key={reason} value={reason}>
                      {reason}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                className="link-button"
                disabled={chosen === ""}
                onClick={() => {
                  onCorrect(bout.id, op, op === "split" ? String(splitWindow(bout, Number(chosen))) : chosen);
                  setValue(null);
                }}
              >
                Apply
              </button>
            </div>
          )}
        </td>
      )}
    </tr>
  );
}
