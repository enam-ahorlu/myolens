/**
 * Everything a reviewer can do to the selected bout, in one place (E3-E6).
 *
 * The same controls used to be repeated on every row of the bout table, which cost a keyboard user
 * three tab stops a bout and put the choice of action a click away from the action itself. Only
 * what the server would accept is offered.
 *
 * Buttons stay focusable while a change is being saved. Disabling the one just pressed would drop
 * the keyboard focus back to the top of the page.
 */

import { useState } from "react";
import type { BoutCorrection, BoutOut, ExclusionReason, UndoOut } from "../lib/api";
import {
  STEP_MS,
  flagDetail,
  mergeCandidates,
  splitWindow,
  suggestedSplit,
  taskName,
} from "../lib/review";
import { TASKS, TASK_LABEL, isTask } from "../lib/tasks";
import { StatusChip } from "./StatusChip";
import { TaskBadge } from "./TaskBadge";

export const EXCLUSION_REASONS: ExclusionReason[] = ["artefact", "transition", "unobserved"];

export type SaveState = { state: "idle" | "saving" | "saved" | "failed"; text: string };

function Key({ children }: { children: string }) {
  return (
    <kbd className="key" aria-hidden="true">
      {children}
    </kbd>
  );
}

export function CorrectionPanel({
  bout,
  bouts,
  calibratedTasks,
  locked,
  pickedMs,
  reason,
  onReason,
  undo,
  save,
  onCorrect,
  onUndo,
  onStep,
  onChecked,
}: {
  bout: BoutOut;
  bouts: BoutOut[];
  calibratedTasks: string[];
  locked: boolean;
  /** A time clicked on the signals, offered as the split point when it falls in this bout. */
  pickedMs: number | null;
  reason: ExclusionReason;
  onReason: (reason: ExclusionReason) => void;
  undo: UndoOut | null;
  save: SaveState;
  onCorrect: (correction: BoutCorrection) => void;
  onUndo: () => void;
  onStep: (by: 1 | -1) => void;
  /** Mark as checked, then move to the next bout that is not. */
  onChecked: () => void;
}) {
  const seconds = (ms: number) => (ms / 1000).toFixed(2);
  const neighbours = mergeCandidates(bout, bouts);
  const saving = save.state === "saving";
  const editable = !locked && !bout.excluded;

  return (
    <section className="correct" aria-label="Selected bout">
      <div className="correct__line">
        {isTask(bout.task) ? <TaskBadge task={bout.task} /> : bout.task}
        <span>
          {seconds(bout.start_ms)} to {seconds(bout.end_ms)} s
        </span>
        <span className="muted">
          {bout.window_count} windows &middot; {Math.round(bout.mean_confidence * 100)}% confidence
          {bout.original_task &&
            bout.original_task !== bout.task &&
            ` · model said ${taskName(bout.original_task).toLowerCase()}`}
        </span>
        {bout.excluded ? (
          <StatusChip tone="excluded" label={`Excluded: ${bout.exclusion_reason ?? "no reason"}`} />
        ) : (
          bout.flagged && <StatusChip tone="advisory" label={flagDetail(bout)} />
        )}
        <span className="correct__nav">
          <button type="button" className="button button--quiet" onClick={() => onStep(-1)}>
            Previous <Key>K</Key>
          </button>
          <button type="button" className="button button--quiet" onClick={() => onStep(1)}>
            Next <Key>J</Key>
          </button>
        </span>
      </div>

      {editable && (
        <>
          <div className="correct__line">
            <span className="correct__label" id="movement-label">
              Movement
            </span>
            <div className="segmented" role="group" aria-labelledby="movement-label">
              {TASKS.map((task, index) => (
                <button
                  key={task}
                  type="button"
                  aria-pressed={task === bout.task}
                  aria-keyshortcuts={String(index + 1)}
                  disabled={!calibratedTasks.includes(task)}
                  title={calibratedTasks.includes(task) ? undefined : "Not calibrated"}
                  onClick={() => {
                    if (task !== bout.task) onCorrect({ op: "relabel", task });
                  }}
                >
                  {TASK_LABEL[task]} <Key>{String(index + 1)}</Key>
                </button>
              ))}
            </div>
          </div>
          <div className="correct__line">
            {bout.window_count > 1 && (
              // Remounted for another bout or a newly picked time, so the offered time follows.
              <SplitControl
                key={`${bout.id}:${bout.end_window}:${pickedMs}`}
                bout={bout}
                pickedMs={pickedMs}
                onSplit={(at_window) => onCorrect({ op: "split", at_window })}
              />
            )}
            {neighbours.map((other) => (
              <button
                key={other.id}
                type="button"
                className="button button--quiet"
                onClick={() => onCorrect({ op: "merge", neighbor_bout_id: other.id })}
              >
                Merge with {other.start_window < bout.start_window ? "previous" : "next"}
              </button>
            ))}
            <span className="correct__group">
              <label htmlFor="exclude-reason">Exclude as</label>
              <select
                id="exclude-reason"
                value={reason}
                onChange={(event) => onReason(event.target.value as ExclusionReason)}
              >
                {EXCLUSION_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="button button--quiet"
                aria-keyshortcuts="x"
                onClick={() => onCorrect({ op: "exclude", reason })}
              >
                Exclude <Key>X</Key>
              </button>
            </span>
          </div>
        </>
      )}

      {!locked && (
        <div className="correct__line">
          {bout.excluded ? (
            <button type="button" className="button" onClick={() => onCorrect({ op: "restore" })}>
              Bring back
            </button>
          ) : (
            <button
              type="button"
              className="button"
              aria-keyshortcuts="c"
              onClick={onChecked}
            >
              {bout.checked ? "Next unchecked" : "Checked, next"} <Key>C</Key>
            </button>
          )}
          {bout.checked && !bout.excluded && (
            <button
              type="button"
              className="button button--quiet"
              onClick={() => onCorrect({ op: "uncheck" })}
            >
              Not checked after all
            </button>
          )}
          {undo && (
            <button
              type="button"
              className="button button--quiet"
              aria-keyshortcuts="u"
              onClick={onUndo}
            >
              Undo {undo.op} at {seconds(undo.start_ms)} s <Key>U</Key>
            </button>
          )}
          <span className="muted" role="status" aria-busy={saving}>
            {save.state !== "failed" && save.text}
          </span>
        </div>
      )}
      {save.state === "failed" && <p role="alert">{save.text}</p>}
    </section>
  );
}

function SplitControl({
  bout,
  pickedMs,
  onSplit,
}: {
  bout: BoutOut;
  pickedMs: number | null;
  onSplit: (atWindow: number) => void;
}) {
  const [value, setValue] = useState(String(suggestedSplit(bout, pickedMs)));
  return (
    <form
      className="correct__group"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (value !== "") onSplit(splitWindow(bout, Number(value)));
      }}
    >
      <label htmlFor="split-time">Split at (s)</label>
      <input
        id="split-time"
        type="number"
        min={((bout.start_window + 1) * STEP_MS) / 1000}
        max={((bout.end_window - 1) * STEP_MS) / 1000}
        step={STEP_MS / 1000}
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      <button type="submit" className="button button--quiet" disabled={value === ""}>
        Split
      </button>
    </form>
  );
}
