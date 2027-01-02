import { useEffect, useState } from "react";
import { ApiError, api, type SessionMetricsOut } from "../lib/api";
import { TASK_LABEL, isTask } from "../lib/tasks";
import { saveFile } from "../lib/dataExport";
import { DataDownload } from "./DataDownload";
import { Glossary } from "./Glossary";
import { Icon } from "./Icon";
import { Loading } from "./Loading";
import { TaskBadge } from "./TaskBadge";

type Measure = "amp_mean" | "amp_peak" | "duty_cycle";

/** The measures a recording can offer, by name. Time active goes when it cannot be trusted. */
function measuresOf({ reference, tasks }: SessionMetricsOut): [Measure, string][] {
  const unit = reference === "recording" ? "% of own peak" : "%CAL";
  const all: [Measure, string][] = [
    ["amp_mean", `Mean strength (${unit})`],
    ["amp_peak", `Peak strength (${unit})`],
    ["duty_cycle", "Time active (%)"],
  ];
  return tasks.some((task) => task.cci_knee.withheld) ? all.slice(0, 2) : all;
}

function fmt(value: number | null, decimals = 1): string {
  return value == null ? "—" : value.toFixed(decimals);
}

function fmtCci(cci: SessionMetricsOut["tasks"][number]["cci_knee"]) {
  if (cci.withheld) return <span className="muted">Not shown</span>;
  return (
    <>
      {fmt(cci.value)}
      <span className="muted cell__note">
        {cci.windows_used} of {cci.windows_total} windows
      </span>
    </>
  );
}

/** Results: the §3.3 metric set (F1) plus the PDF export (G1) -- reachable only once a session
 * is approved, since approval is the explicit gate before any metric exists (E7).
 *
 * One table across movements, because the question asked of these numbers is how a muscle differs
 * between them. One card per movement made the reader carry figures from one table to the next. */
export function SessionResults({
  sessionId,
  participantId,
}: {
  sessionId: string;
  participantId: string;
}) {
  const [metrics, setMetrics] = useState<SessionMetricsOut | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [measure, setMeasure] = useState<Measure>("amp_mean");

  useEffect(() => {
    let cancelled = false;
    api
      .getSessionMetrics(sessionId)
      .then((result) => {
        if (!cancelled) setMetrics(result);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : "Could not load metrics.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  async function handleExport() {
    setError(null);
    try {
      setExporting(true);
      const blob = await api.exportSession(sessionId);
      saveFile(blob, `myolens-session-${sessionId}.pdf`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Export failed. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  // The bars share one scale, so any two cells of the table can be compared.
  const top = Math.max(1, ...(metrics?.tasks ?? []).flatMap((t) => t[measure].map((v) => v ?? 0)));

  const measures = metrics ? measuresOf(metrics) : [];
  const ownPeak = metrics?.reference === "recording";
  const withheld = metrics?.tasks.some((t) => t.cci_knee.withheld || t.cci_ankle.withheld);

  return (
    <section className="card">
      <h2 className="card__title">Results</h2>
      {error && (
        <p role="alert">
          {error}
        </p>
      )}
      {!metrics && !error && <Loading what="the results" />}
      {metrics && (
        <>
          <p className="muted">
            {metrics.flagged_count} bout{metrics.flagged_count === 1 ? "" : "s"} flagged ·{" "}
            {metrics.tasks.length} task{metrics.tasks.length === 1 ? "" : "s"} with approved data
          </p>
          {metrics.tasks.length === 0 && (
            <p className="muted">No task had any non-excluded bout, so there is nothing to report.</p>
          )}
          {metrics.tasks.length > 0 && (
            <>
              <table aria-label="Summary by movement">
                <thead>
                  <tr>
                    <th>Movement</th>
                    <th className="num">Bouts</th>
                    <th className="num">Total time</th>
                    <th className="num">Model confidence, before corrections</th>
                    <th className="num">Correction rate</th>
                    <th className="num">Co-contraction, knee</th>
                    <th className="num">Co-contraction, ankle</th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.tasks.map((task) => (
                    <tr key={task.task}>
                      <th scope="row">
                        {isTask(task.task) ? <TaskBadge task={task.task} /> : task.task}
                      </th>
                      <td className="num">{task.bout_count}</td>
                      <td className="num">{fmt(task.bout_duration_total_s, 1)} s</td>
                      <td className="num">{fmt(task.model_confidence_mean * 100, 0)}%</td>
                      <td className="num">{fmt(task.correction_rate_pct, 1)}%</td>
                      <td className="num">{fmtCci(task.cci_knee)}</td>
                      <td className="num">{fmtCci(task.cci_ankle)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {withheld && (
                <p className="muted">
                  Some figures are not shown. Without a calibration, co-contraction and time active
                  can only be trusted when the recording holds all four movements.
                  {metrics.tasks.some((t) => !t.cci_ankle.withheld) &&
                    " Co-contraction at the ankle also holds in a recording of level walking alone."}
                </p>
              )}

              <h3 className="card__section">Each muscle, across movements</h3>
              <div className="segmented" role="group" aria-label="Measure">
                {measures.map(([key, name]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={key === measure}
                    onClick={() => setMeasure(key)}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <table aria-label={`${measures.find(([key]) => key === measure)?.[1]} by muscle and movement`}>
                <thead>
                  <tr>
                    <th>Muscle</th>
                    {metrics.tasks.map((task) => (
                      <th key={task.task} className="num">
                        {isTask(task.task) ? TASK_LABEL[task.task] : task.task}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {metrics.channels.map((channel, index) => (
                    <tr key={channel}>
                      <th scope="row">{channel.replace(/^sEMG: /, "")}</th>
                      {metrics.tasks.map((task) => (
                        <td key={task.task} className="num">
                          {fmt(task[measure][index])}
                          <span className="meter" aria-hidden="true">
                            <span style={{ width: `${(100 * (task[measure][index] ?? 0)) / top}%` }} />
                          </span>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <details className="explain">
                <summary>What these numbers mean</summary>
                <Glossary only={[ownPeak ? "percentOwn" : "percentCal", "duty", "cci", "correction", "confidence", "window"]} />
              </details>
            </>
          )}
          <p>
            <button
              type="button"
              className="button"
              onClick={() => void handleExport()} disabled={exporting}>
              <Icon name="download" /> {exporting ? "Preparing PDF…" : "Download PDF report"}
            </button>
          </p>
          <DataDownload
            sessions={[{ id: sessionId, participant_id: participantId }]}
            name={`session-${sessionId}`}
          />
        </>
      )}
    </section>
  );
}
