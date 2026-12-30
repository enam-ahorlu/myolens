/**
 * Muscle activity per channel, on the same time axis as the segmentation timeline.
 *
 * A reviewer was asked to correct bouts without seeing any signal. Each row is one muscle's
 * envelope as a percentage of its calibration peak. All rows share one vertical scale, so a quiet
 * muscle looks quiet. The highlighted band is the bout being looked at in the table.
 *
 * Clicking a plot picks a time, which selects the bout there and becomes its suggested split point.
 * That is a pointer shortcut only: the table offers the same selection and split time by keyboard.
 */

import { useEffect, useState } from "react";
import { ApiError, api, type BoutOut, type EnvelopeOut } from "../lib/api";
import { axisTicks } from "../lib/review";

const HEIGHT = 100;

function areaPath(values: number[], ceiling: number): string {
  const points = values.map(
    (value, index) => `L${index} ${(HEIGHT - (Math.min(value, ceiling) / ceiling) * HEIGHT).toFixed(1)}`,
  );
  return `M0 ${HEIGHT}${points.join("")}L${values.length - 1} ${HEIGHT}Z`;
}

export function SignalTraces({
  sessionId,
  durationMs,
  activeBout,
  pickedMs,
  onPick,
}: {
  sessionId: string;
  /** End of the timeline above, so both share one axis. */
  durationMs: number;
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

  if (error) return <p className="muted">Muscle signals unavailable. {error}</p>;
  if (!trace) return <p className="muted">Loading muscle signals…</p>;

  const channels = Object.entries(trace.channels);
  const bins = Math.max(2, Math.round(durationMs / trace.bin_ms));
  const ceiling = channels.reduce(
    (highest, [, values]) => (values ?? []).reduce((a, b) => Math.max(a, b), highest),
    100,
  );
  // The plot spans `bins - 1` units for the whole recording, so times are scaled by share of it.
  const toX = (ms: number) => (ms / durationMs) * (bins - 1);

  function handleClick(event: React.MouseEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width === 0) return;
    const share = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    onPick(share * durationMs);
  }

  return (
    <figure className="traces">
      {channels.map(([name, values]) => {
        const visible = values?.slice(0, bins);
        const label = name.replace(/^sEMG: /, "");
        return (
          <div key={name} className="time-row">
            <span className="time-row__label">{label}</span>
            {visible && visible.length > 1 ? (
              <svg
                className="traces__plot"
                viewBox={`0 0 ${bins - 1} ${HEIGHT}`}
                preserveAspectRatio="none"
                role="img"
                aria-label={`${label}: highest activity ${Math.round(Math.max(...visible))}% of calibration peak`}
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
                <path className="traces__area" d={areaPath(visible, ceiling)} />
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
              <span className="time-row__empty">No usable calibration signal</span>
            )}
          </div>
        );
      })}
      <div className="time-row" aria-hidden="true">
        <span />
        <div className="time-axis">
          {axisTicks(durationMs).map((seconds) => (
            <span key={seconds} style={{ left: `${((seconds * 1000) / durationMs) * 100}%` }}>
              {seconds}s
            </span>
          ))}
        </div>
      </div>
      <figcaption className="muted">
        Muscle activity, % of calibration peak (0 to {Math.round(ceiling)}% on every row). Click a
        movement or a signal to find its bout in the table.
      </figcaption>
    </figure>
  );
}
