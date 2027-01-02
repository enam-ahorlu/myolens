/**
 * Muscle activity per channel, on the same time axis as the segmentation timeline.
 *
 * A reviewer was asked to correct bouts without seeing any signal. Each row is one muscle's
 * envelope as a percentage of its calibration peak, or its own peak without a calibration. All rows share one vertical scale, so a quiet
 * muscle looks quiet. The signal takes the colour of the movement it is labelled as, so a relabel
 * shows in the signal itself. The highlighted band is the selected bout.
 *
 * Clicking a plot picks a time, which selects the bout there and becomes its suggested split point.
 * That is a pointer shortcut only: the bout list and the split field do the same by keyboard.
 */

import { Loading } from "./Loading";
import { PLACEMENT } from "../lib/montage";
import { useEffect, useMemo, useState } from "react";
import { ApiError, api, type BoutOut, type EnvelopeOut } from "../lib/api";
import { axisTicks, type View } from "../lib/review";
import { TASK_COLOUR_VAR, isTask } from "../lib/tasks";

const HEIGHT = 100;
const UNLABELLED = "var(--night-edge)";

/** Where the colour changes along the recording: exactly at each bout's edges, never a blend. */
function colourStops(bouts: BoutOut[]): { ms: number; colour: string }[] {
  let end = 0;
  return [...bouts]
    .sort((a, b) => a.start_ms - b.start_ms)
    .flatMap((bout) => {
      const colour = !bout.excluded && isTask(bout.task) ? TASK_COLOUR_VAR[bout.task] : UNLABELLED;
      const gap = [end, bout.start_ms].map((ms) => ({ ms, colour: UNLABELLED }));
      const stops = [bout.start_ms, bout.end_ms].map((ms) => ({ ms, colour }));
      const all = bout.start_ms > end ? [...gap, ...stops] : stops;
      end = bout.end_ms;
      return all;
    });
}

function areaPath(values: number[], ceiling: number): string {
  const points = values.map(
    (value, index) => `L${index} ${(HEIGHT - (Math.min(value, ceiling) / ceiling) * HEIGHT).toFixed(1)}`,
  );
  return `M0 ${HEIGHT}${points.join("")}L${values.length - 1} ${HEIGHT}Z`;
}

export function SignalTraces({
  sessionId,
  peak,
  durationMs,
  view = { start: 0, end: durationMs },
  bouts,
  activeBout,
  pickedMs,
  onPick,
}: {
  sessionId: string;
  /** What the percentages are of, in words. */
  peak: string;
  /** End of the timeline above, so both share one axis. */
  durationMs: number;
  /** The stretch on screen. The whole recording when left out. */
  view?: View;
  bouts: BoutOut[];
  activeBout: BoutOut | null;
  pickedMs: number | null;
  onPick: (ms: number) => void;
}) {
  const [trace, setTrace] = useState<EnvelopeOut | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setTrace(null);
    setError(null);
    api
      .getSessionEnvelope(sessionId)
      .then((result) => {
        if (!cancelled) setTrace(result);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : "Could not load the muscle signals.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  const plots = useMemo(() => {
    // The database does not keep a map's order, so the muscles are put back in montage order here.
    const order = PLACEMENT.map(({ channel }) => `sEMG: ${channel}`);
    const channels = Object.entries(trace?.channels ?? {}).sort(
      ([a], [b]) => order.indexOf(a) - order.indexOf(b),
    );
    const bins = Math.max(2, Math.round(durationMs / (trace?.bin_ms ?? 1)));
    const ceiling = channels.reduce(
      (highest, [, values]) => (values ?? []).reduce((a, b) => Math.max(a, b), highest),
      100,
    );
    const rows = channels.map(([name, values]) => {
      const drawn = values?.slice(0, bins);
      return {
        label: name.replace(/^sEMG: /, ""),
        path: drawn && drawn.length > 1 ? areaPath(drawn, ceiling) : null,
        highest: Math.round((drawn ?? []).reduce((a, b) => Math.max(a, b), 0)),
      };
    });
    return { bins, ceiling, rows };
  }, [trace, durationMs]);

  if (error) return <p className="muted">Muscle signals unavailable. {error}</p>;
  if (!trace) return <Loading what="muscle signals" lines={6} />;

  const { bins, ceiling, rows } = plots;
  const length = view.end - view.start;
  // The plot spans `bins - 1` units for the whole recording, so times are scaled by share of it.
  const toX = (ms: number) => (ms / durationMs) * (bins - 1);

  function handleClick(event: React.MouseEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width === 0) return;
    const share = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    onPick(view.start + share * length);
  }

  return (
    <figure className="traces">
      <svg className="traces__colours" aria-hidden="true" focusable="false">
        <linearGradient id="trace-colours" gradientUnits="userSpaceOnUse" x2={bins - 1}>
          {colourStops(bouts).map(({ ms, colour }, index) => (
            <stop key={index} offset={ms / durationMs} stopColor={colour} />
          ))}
        </linearGradient>
      </svg>
      {rows.map(({ label, path, highest }) => {
        return (
          <div key={label} className="time-row">
            <span className="time-row__label">{label}</span>
            {path ? (
              <svg
                className="traces__plot"
                viewBox={`${toX(view.start)} 0 ${toX(length)} ${HEIGHT}`}
                preserveAspectRatio="none"
                role="img"
                aria-label={`${label}: highest activity ${highest}% of ${peak}`}
                onClick={handleClick}
              >
                {activeBout && (
                  <rect
                    className="traces__active"
                    x={toX(activeBout.start_ms)}
                    width={toX(activeBout.end_ms - activeBout.start_ms)}
                    y={0}
                    height={HEIGHT}
                  />
                )}
                <path className="traces__area" d={path} fill="url(#trace-colours)" />
                {pickedMs != null && (
                  <line
                    className="traces__picked"
                    x1={toX(pickedMs)}
                    x2={toX(pickedMs)}
                    y1={0}
                    y2={HEIGHT}
                  />
                )}
              </svg>
            ) : (
              <span className="time-row__empty">No usable signal</span>
            )}
          </div>
        );
      })}
      <div className="time-row" aria-hidden="true">
        <span />
        <div className="time-axis">
          {axisTicks(view.start, view.end).map((seconds) => (
            <span key={seconds} style={{ left: `${((seconds * 1000 - view.start) / length) * 100}%` }}>
              {seconds}s
            </span>
          ))}
        </div>
      </div>
      <figcaption className="muted">
        Muscle activity, % of {peak} (0 to {Math.round(ceiling)}% on every row). Click a
        signal to select the bout there.
      </figcaption>
    </figure>
  );
}
