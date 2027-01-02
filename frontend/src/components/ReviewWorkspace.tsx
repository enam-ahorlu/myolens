/**
 * The review screen: signals, the selected bout with its corrections, and the list of bouts.
 *
 * On a wide screen the list sits beside the signals and scrolls on its own, so the signal, the
 * choice and the queue are always in view together. On a narrow one they stack.
 *
 * Single-key shortcuts work only while the focus is somewhere in here and not in a field, which is
 * what WCAG 2.1.4 asks of them.
 */

import { useEffect, useRef, useState } from "react";
import type { BoutCorrection, BoutCorrectionOut, BoutOut, ExclusionReason, UndoOut } from "../lib/api";
import {
  MIN_VIEW_MS,
  boutAt,
  isUnchecked,
  mergeCandidates,
  nextUnchecked,
  taskName,
  viewAround,
  type View,
} from "../lib/review";
import { TASKS, isTask } from "../lib/tasks";
import { CorrectionPanel, type SaveState } from "./CorrectionPanel";
import { SessionTimeline, TimelineLegend, TimelineOverview } from "./SessionTimeline";
import { SignalTraces } from "./SignalTraces";
import { StatusChip } from "./StatusChip";
import { TaskBadge } from "./TaskBadge";

export function ReviewWorkspace({
  sessionId,
  bouts,
  calibratedTasks,
  ownPeak,
  locked,
  undo,
  save,
  onCorrect,
  onUndo,
}: {
  sessionId: string;
  /** In review order: least certain first. */
  bouts: BoutOut[];
  calibratedTasks: string[];
  /** There was no calibration: signals are drawn against their own peak. */
  ownPeak: boolean;
  locked: boolean;
  undo: UndoOut | null;
  save: SaveState;
  /** Both resolve to what changed, or `null` when nothing did. */
  onCorrect: (bout: BoutOut, correction: BoutCorrection) => Promise<BoutCorrectionOut | null>;
  onUndo: () => Promise<BoutCorrectionOut | null>;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pickedMs, setPickedMs] = useState<number | null>(null);
  const [inTimeOrder, setInTimeOrder] = useState(false);
  const [zoom, setZoom] = useState<View | null>(null);
  const [reason, setReason] = useState<ExclusionReason>("artefact");
  // Counts requests to bring the selected row into view, with or without the keyboard focus.
  const [reveal, setReveal] = useState({ count: 0, focus: false });
  const list = useRef<HTMLDivElement>(null);

  const shown = inTimeOrder ? [...bouts].sort((a, b) => a.start_ms - b.start_ms) : bouts;
  const selected = shown.find((b) => b.id === selectedId) ?? shown[0];
  const durationMs = Math.max(0, ...bouts.map((b) => b.end_ms));
  const view = zoom ?? { start: 0, end: durationMs };
  const unchecked = bouts.filter(isUnchecked).length;
  const included = bouts.filter((b) => !b.excluded).length;

  useEffect(() => {
    if (reveal.count === 0) return;
    const box = list.current;
    const row = box?.querySelector<HTMLElement>("[aria-current=true]");
    if (!box || !row) return;
    // Some corrections remove the very control that was pressed, which would leave the focus nowhere.
    const lost = document.activeElement === document.body;
    if (reveal.focus || lost) row.querySelector("button")?.focus({ preventScroll: true });
    if (box.scrollHeight > box.clientHeight) {
      // Only the list scrolls. scrollIntoView would move the page as well.
      const head = box.querySelector("thead")?.getBoundingClientRect().height ?? 0;
      const top = row.getBoundingClientRect().top - box.getBoundingClientRect().top;
      const bottom = top + row.offsetHeight;
      if (top < head) box.scrollTop += top - head;
      else if (bottom > box.clientHeight) box.scrollTop += bottom - box.clientHeight;
    } else if (reveal.focus) {
      row.scrollIntoView?.({ block: "nearest" });
    }
  }, [reveal]);

  const focusInList = () => list.current?.contains(document.activeElement) ?? false;

  function select(bout: BoutOut, focus = focusInList()) {
    setSelectedId(bout.id);
    setReveal((prev) => ({ count: prev.count + 1, focus }));
    setZoom((prev) => {
      if (!prev || (bout.start_ms >= prev.start && bout.end_ms <= prev.end)) return prev;
      return viewAround((bout.start_ms + bout.end_ms) / 2, prev.end - prev.start, durationMs);
    });
  }

  function step(by: number) {
    const next = shown[shown.indexOf(selected) + by];
    if (next) select(next);
  }

  function pick(ms: number) {
    setPickedMs(ms);
    const bout = boutAt(bouts, ms);
    if (bout) select(bout, false);
  }

  function zoomBy(factor: number) {
    const middle = (selected.start_ms + selected.end_ms) / 2;
    const centre = middle >= view.start && middle <= view.end ? middle : (view.start + view.end) / 2;
    const next = viewAround(centre, (view.end - view.start) * factor, durationMs);
    setZoom(next.end - next.start >= durationMs ? null : next);
  }

  async function correct(correction: BoutCorrection) {
    const focus = focusInList();
    // An excluded bout is dealt with and drops to the end of the list, so carry on down the queue.
    const next = correction.op === "exclude" ? nextUnchecked(shown, selected.id) : null;
    const result = await onCorrect(selected, correction);
    if (result?.bouts[0]) select(next ?? result.bouts[0], focus);
  }

  async function takeBack() {
    if (!undo) return;
    const focus = focusInList();
    const result = await onUndo();
    if (result?.bouts[0]) select(result.bouts[0], focus);
  }

  function checkAndMoveOn() {
    if (isUnchecked(selected)) void onCorrect(selected, { op: "check" });
    const next = nextUnchecked(shown, selected.id);
    if (next) select(next);
  }

  function handleKey(event: React.KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if ((event.target as HTMLElement).closest("input, select, textarea")) return;
    const key = event.key.toLowerCase();
    const task = TASKS[Number(key) - 1];
    const editable = !locked && !selected.excluded;

    let action: (() => void) | null = null;
    if (key === "j") action = () => step(1);
    else if (key === "k") action = () => step(-1);
    else if (key === "arrowdown" && focusInList()) action = () => step(1);
    else if (key === "arrowup" && focusInList()) action = () => step(-1);
    else if (key === "home" && focusInList()) action = () => select(shown[0]);
    else if (key === "end" && focusInList()) action = () => select(shown[shown.length - 1]);
    else if (key === "+" || key === "=") action = () => zoomBy(0.5);
    else if (key === "-") action = () => zoomBy(2);
    else if (key === "0") action = () => setZoom(null);
    else if (key === "u" && !locked) action = () => void takeBack();
    else if (key === "c" && !locked) action = checkAndMoveOn;
    else if (key === "x" && editable) action = () => void correct({ op: "exclude", reason });
    else if (key === "m" && editable) {
      const other = mergeCandidates(selected, bouts).at(-1);
      if (other) action = () => void correct({ op: "merge", neighbor_bout_id: other.id });
    } else if (key === "s" && editable) {
      action = () => document.getElementById("split-time")?.focus();
    } else if (task && editable && task !== selected.task && calibratedTasks.includes(task)) {
      action = () => void correct({ op: "relabel", task });
    }
    if (!action) return;
    event.preventDefault();
    action();
  }

  if (!selected) return null;
  const length = view.end - view.start;

  return (
    // Focusable so that a click on the signals leaves the shortcuts working.
    <div className="review" tabIndex={-1} onKeyDown={handleKey}>
      <div className="review__signals stage">
        <TimelineLegend />
        <div className="row review__zoom" role="group" aria-label="Zoom">
          <button
            type="button"
            className="button button--quiet"
            aria-label="Zoom out"
            disabled={!zoom}
            onClick={() => zoomBy(2)}
          >
            &minus;
          </button>
          <button
            type="button"
            className="button button--quiet"
            aria-label="Zoom in"
            disabled={length <= MIN_VIEW_MS}
            onClick={() => zoomBy(0.5)}
          >
            +
          </button>
          <button
            type="button"
            className="button button--quiet"
            disabled={!zoom}
            onClick={() => setZoom(null)}
          >
            Whole recording
          </button>
          {zoom && (
            <>
              <button
                type="button"
                className="button button--quiet"
                disabled={view.start <= 0}
                onClick={() => setZoom(viewAround(view.start, length, durationMs))}
              >
                &larr; Earlier
              </button>
              <button
                type="button"
                className="button button--quiet"
                disabled={view.end >= durationMs}
                onClick={() => setZoom(viewAround(view.end, length, durationMs))}
              >
                Later &rarr;
              </button>
            </>
          )}
        </div>
        <TimelineOverview
          bouts={bouts}
          durationMs={durationMs}
          view={view}
          onCentre={(ms) => {
            if (zoom) setZoom(viewAround(ms, length, durationMs));
            else pick(ms);
          }}
        />
        <SignalTraces
          sessionId={sessionId}
          peak={ownPeak ? "own peak" : "calibration peak"}
          durationMs={durationMs}
          view={view}
          bouts={bouts}
          activeBout={selected}
          pickedMs={pickedMs}
          onPick={pick}
        />
        <SessionTimeline
          bouts={bouts}
          view={view}
          activeBoutId={selected.id}
          onSelect={(id) => {
            const bout = bouts.find((b) => b.id === id);
            if (bout) select(bout, false);
          }}
        />
      </div>
      <div className="review__selected">
        <CorrectionPanel
          bout={selected}
          bouts={bouts}
          calibratedTasks={calibratedTasks}
          locked={locked}
          pickedMs={pickedMs}
          reason={reason}
          onReason={setReason}
          undo={undo}
          save={save}
          onCorrect={(correction) => void correct(correction)}
          onUndo={() => void takeBack()}
          onStep={step}
          onChecked={checkAndMoveOn}
        />
      </div>
      <div className="review__queue">
        <div className="row review-order">
          {!locked && (
            <strong>
              {included - unchecked} of {included} checked
            </strong>
          )}
          <label htmlFor="bout-order">Order</label>
          <select
            id="bout-order"
            value={inTimeOrder ? "time" : "certainty"}
            onChange={(event) => setInTimeOrder(event.target.value === "time")}
          >
            <option value="certainty">Least certain first</option>
            <option value="time">As recorded</option>
          </select>
        </div>
        <div ref={list} className="review__list">
          <table>
            <caption className="visually-hidden">
              Bouts. Use the up and down arrow keys to move between them.
            </caption>
            <thead>
              <tr>
                <th>Movement</th>
                <th className="num">Time (s)</th>
                <th className="num">Confidence</th>
                <th>Review</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((bout) => (
                <BoutRow
                  key={bout.id}
                  bout={bout}
                  locked={locked}
                  current={bout.id === selected.id}
                  onSelect={() => select(bout, true)}
                />
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <details className="review__keys">
        <summary>Keyboard shortcuts</summary>
        <p className="muted">
          They work while the focus is in this review, and not in a field. <kbd>J</kbd> and{" "}
          <kbd>K</kbd>, or the arrow keys in the list: next and previous bout. <kbd>1</kbd> to{" "}
          <kbd>4</kbd>: change the movement. <kbd>C</kbd>: mark as checked and go on. <kbd>S</kbd>:
          go to the split time. <kbd>M</kbd>: merge with the touching bout of the same movement.{" "}
          <kbd>X</kbd>: exclude for the reason shown. <kbd>U</kbd>: undo. <kbd>+</kbd>,{" "}
          <kbd>-</kbd> and <kbd>0</kbd>: zoom in, zoom out, whole recording.
        </p>
      </details>
    </div>
  );
}

function BoutRow({
  bout,
  locked,
  current,
  onSelect,
}: {
  bout: BoutOut;
  locked: boolean;
  current: boolean;
  onSelect: () => void;
}) {
  const time = `${(bout.start_ms / 1000).toFixed(1)} to ${(bout.end_ms / 1000).toFixed(1)}`;
  return (
    <tr
      data-bout={bout.id}
      className={current ? "bout-row bout-row--active" : "bout-row"}
      aria-current={current || undefined}
      onClick={onSelect}
    >
      <td>
        {/* One tab stop for the whole list. The arrow keys move it. */}
        <button
          type="button"
          className="bout-row__select"
          tabIndex={current ? 0 : -1}
          aria-label={`${taskName(bout.task)}, ${time} seconds`}
        >
          {isTask(bout.task) ? <TaskBadge task={bout.task} /> : bout.task}
        </button>
      </td>
      <td className="num">{time}</td>
      <td className="num">{Math.round(bout.mean_confidence * 100)}%</td>
      <td>
        {bout.excluded ? (
          <StatusChip tone="excluded" label={bout.exclusion_reason ?? "Excluded"} />
        ) : bout.checked ? (
          <StatusChip tone="verified" label={bout.corrected ? "Corrected" : "Checked"} />
        ) : bout.flagged ? (
          <StatusChip tone="advisory" label="Flagged" />
        ) : (
          // Not "Verified": nobody has checked this bout, the model just raised no flag.
          <span className="muted">{locked ? "Approved" : "No flag"}</span>
        )}
      </td>
    </tr>
  );
}
