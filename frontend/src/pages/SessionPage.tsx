/**
 * Session upload, automatic segmentation, and segmentation review for one participant
 * (D1-D8 and E3-E8, SRS §4.2 D/E).
 *
 * Reached two ways, and they are deliberately the same screen. `/participants/:id/session` is
 * the upload flow for a new recording; `/participants/:id/session/:sessionId` reopens an
 * existing one, hydrating from `GET /v1/sessions/{sid}` -- which returns exactly what
 * `POST .../segment` returns, so "just segmented" and "opened an hour later" are one state.
 *
 * That retrieval route did not exist at first, and its absence was the sharpest thing the
 * examiner walkthrough found: a correction "persisted" (E3) into Firestore and was then
 * unobservable from anywhere. Close the tab and the segmentation was gone for good.
 *
 * Corrections (relabel/split/merge/exclude) return only the bouts a single PATCH touched, plus
 * any id it removed (split adds one, merge removes one) -- `applyCorrection` reconciles that
 * into the full bout list locally rather than re-fetching the lot for a one-bout change.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ApiError,
  UPLOAD_ACCEPT,
  api,
  type BoutCorrectionOut,
  type BoutOut,
  type ExclusionReason,
  type SegmentationOut,
  type SessionOut,
} from "../lib/api";
import { BoutRow, type ReviewOp } from "../components/BoutRow";
import { SessionResults } from "../components/SessionResults";
import { ParticipantCrumb } from "../components/ParticipantCrumb";
import { SessionTimeline, TimelineLegend } from "../components/SessionTimeline";
import { SignalWarnings } from "../components/SignalWarnings";
import { SessionStatusChip } from "../components/SessionStatusChip";
import { SignalTraces } from "../components/SignalTraces";
import { applyReviewOrder, boutAt } from "../lib/review";
import { TASKS, TASK_LABEL, isTask, type Task } from "../lib/tasks";

type Phase = "idle" | "signing" | "uploading" | "registering" | "segmenting" | "approving";

export function SessionPage() {
  const { participantId, sessionId } = useParams<{
    participantId: string;
    sessionId?: string;
  }>();
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [session, setSession] = useState<SessionOut | null>(null);
  const [bouts, setBouts] = useState<BoutOut[]>([]);
  const [flaggedCount, setFlaggedCount] = useState(0);
  const [calibratedTasks, setCalibratedTasks] = useState<string[]>([]);
  const [performed, setPerformed] = useState<Task[]>([...TASKS]);
  const [useChecked, setUseChecked] = useState(true);
  const [allChecked, setAllChecked] = useState(false);
  const [activeBoutId, setActiveBoutId] = useState<string | null>(null);
  const [pickedMs, setPickedMs] = useState<number | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ boutId: string; count: number } | null>(null);
  const [inTimeOrder, setInTimeOrder] = useState(false);
  const navigate = useNavigate();
  // The recording this page already holds, so moving to its own address does not fetch it again.
  const loadedId = useRef<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const applySegmentation = useCallback((result: SegmentationOut) => {
    loadedId.current = result.session.id;
    setSession(result.session);
    setBouts(applyReviewOrder(result.bouts));
    setFlaggedCount(result.flagged_count);
    setCalibratedTasks(result.calibrated_tasks);
  }, []);

  // Reopening a recording. `sessionId` is present only on /participants/:id/session/:sessionId,
  // which the participant page's recordings list links to; the bare /session route is still the
  // upload screen and this effect does nothing there. The fetched shape is exactly what
  // `segmentSession` returns, so an hour-old session and a just-segmented one are the same state.
  useEffect(() => {
    if (!sessionId || loadedId.current === sessionId) return;
    let cancelled = false;
    setError(null);
    api
      .getSession(sessionId)
      .then((result) => {
        if (cancelled) return;
        applySegmentation(result);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : "Could not load this recording.");
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, applySegmentation]);

  const busy = phase !== "idle";

  async function handleUpload(event: React.FormEvent) {
    event.preventDefault();
    if (!participantId || !file) return;
    setError(null);
    setNotice(null);
    setBouts([]);

    try {
      setPhase("signing");
      const contentType = api.contentTypeFor(file.name);
      const signed = await api.signUpload("session", participantId, contentType);

      setPhase("uploading");
      await api.putToSignedUrl(signed.upload_url, contentType, file);

      setPhase("registering");
      const created = await api.createSession(participantId, signed.object_name);
      loadedId.current = created.id;
      setSession(created);
      setFile(null);
      // Give the recording its own address at once, so a refresh reopens it instead of losing it.
      navigate(`/participants/${participantId}/session/${created.id}`, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Session upload failed. Please try again.");
    } finally {
      setPhase("idle");
    }
  }

  function applyCorrection(result: BoutCorrectionOut) {
    setBouts((prev) => {
      const kept = prev.filter((b) => !result.removed_bout_ids.includes(b.id));
      for (const updated of result.bouts) {
        const index = kept.findIndex((b) => b.id === updated.id);
        if (index >= 0) kept[index] = updated;
        else kept.push(updated);
      }
      const sorted = applyReviewOrder(kept);
      setFlaggedCount(sorted.filter((b) => b.flagged && !b.excluded).length);
      return sorted;
    });
  }

  async function handleSegment(tasks: string[], withChecked: boolean) {
    if (!session) return;
    setError(null);
    setNotice(null);
    try {
      setPhase("segmenting");
      const result = await api.segmentSession(session.id, tasks, withChecked);
      applySegmentation(result);
      setAllChecked(false);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Segmentation failed. Please try again.",
      );
    } finally {
      setPhase("idle");
    }
  }

  async function handleCorrect(boutId: string, op: ReviewOp, value: string) {
    if (!session) return;
    setError(null);
    setNotice(null);
    try {
      const result = await api.correctBout(
        session.id,
        boutId,
        op === "relabel"
          ? { op, task: value }
          : op === "split"
            ? { op, at_window: Number(value) }
            : op === "merge"
              ? { op, neighbor_bout_id: value }
              : { op, reason: value as ExclusionReason },
      );
      applyCorrection(result);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "That correction failed. Please try again.");
    }
  }

  async function handleApprove() {
    if (!session) return;
    setError(null);
    setNotice(null);
    try {
      setPhase("approving");
      const updated = await api.approveSession(session.id, allChecked);
      setSession(updated);
      setNotice("Segmentation approved. Metrics and export can now be computed.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Approval failed. Please try again.");
    } finally {
      setPhase("idle");
    }
  }

  function selectBout(boutId: string) {
    setActiveBoutId(boutId);
    setFocusRequest((prev) => ({ boutId, count: (prev?.count ?? 0) + 1 }));
  }

  function handlePick(ms: number) {
    setPickedMs(ms);
    const bout = boutAt(bouts, ms);
    if (bout) selectBout(bout.id);
  }

  const shownBouts = inTimeOrder ? [...bouts].sort((a, b) => a.start_ms - b.start_ms) : bouts;
  const recordedAt = session?.created_at ? new Date(session.created_at).toLocaleString() : null;
  const limitedTo =
    session?.performed_tasks && session.performed_tasks.length < TASKS.length
      ? session.performed_tasks
      : null;
  const locked = session?.status === "approved";
  const timelineEndMs = Math.max(0, ...bouts.map((b) => b.end_ms));

  return (
    <div className="page">
      {participantId && <ParticipantCrumb participantId={participantId} />}
      <h2 className="page__title">{recordedAt ? `Session, uploaded ${recordedAt}` : "Session"}</h2>

      {error && (
        <p role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}

      {/* Reopening a recording is for reviewing it. Uploading another belongs on its own route. */}
      {!sessionId && (
        <section className="card">
          <h3 className="card__title">Upload a recording</h3>
          <p className="muted">
            A raw sEMG recording CSV, up to ten minutes, matching the nine-channel montage. Once
            registered you can run automatic segmentation on it.
          </p>
          <form onSubmit={(event) => void handleUpload(event)}>
            <label htmlFor="session-file">Session recording CSV</label>
            <input
              id="session-file"
              type="file"
              // Gzip belongs here because the rest of this component already knows about it:
              // contentTypeFor() returns application/gzip for a .gz name, the signed URL is minted
              // for that type, and the backend reads either. Omitting it here made the file picker
              // grey out the only recordings the product ships.
              accept={UPLOAD_ACCEPT}
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              disabled={busy}
            />
            <button type="submit" disabled={!file || busy}>
              {phase === "signing" && "Requesting upload URL…"}
              {phase === "uploading" && "Uploading…"}
              {phase === "registering" && "Registering…"}
              {(phase === "idle" || phase === "segmenting" || phase === "approving") && "Upload"}
            </button>
          </form>
        </section>
      )}

      {session && (
        <section className="card">
          <div className="row">
            <SessionStatusChip status={session.status} />
            <span>
              {session.duration_seconds.toFixed(1)}s
              {limitedTo &&
                ` · limited to: ${limitedTo.map((t) => (isTask(t) ? TASK_LABEL[t] : t)).join(", ")}`}
            </span>
          </div>
          <p className="muted">
            Session {session.id} · {session.sample_count} samples
            {session.window_count != null && ` · ${session.window_count} windows`}
          </p>
          <SignalWarnings warnings={session.signal_warnings} />
          {session.learned_from > 0 && (
            <p className="muted">
              Labelled with the help of {session.learned_from} earlier recordings you checked for
              this participant.
            </p>
          )}
          {session.learned_from > 0 && session.status === "segmented" && (
            <>
              <button
                type="button"
                className="button button--secondary"
                onClick={() => void handleSegment(session.performed_tasks ?? performed, false)}
                disabled={busy}
              >
                {phase === "segmenting" ? "Segmenting…" : "Run again without them"}
              </button>
              <p className="muted">Running again replaces the bouts below and any corrections.</p>
            </>
          )}
          {session.status === "uploaded" && (
            <>
              <fieldset disabled={busy}>
                <legend>Movements performed in this recording</legend>
                {TASKS.map((task) => (
                  <label key={task} className="row">
                    <input
                      type="checkbox"
                      checked={performed.includes(task)}
                      onChange={(event) =>
                        setPerformed((prev) =>
                          TASKS.filter((t) => (t === task ? event.target.checked : prev.includes(t))),
                        )
                      }
                    />
                    {TASK_LABEL[task]}
                  </label>
                ))}
                <p className="muted">
                  Untick any movement that did not happen, so nothing is labelled as it. Leave a
                  movement ticked if you are not sure.
                </p>
              </fieldset>
              <label className="row">
                <input
                  type="checkbox"
                  checked={useChecked}
                  onChange={(event) => setUseChecked(event.target.checked)}
                  disabled={busy}
                />
                Learn from this participant&rsquo;s checked recordings, once there are five
              </label>
              <button
                type="button"
                className="button"
                onClick={() => void handleSegment(performed, useChecked)}
                disabled={busy || performed.length === 0}
              >
                {phase === "segmenting" ? "Segmenting…" : "Run segmentation"}
              </button>
            </>
          )}
        </section>
      )}

      {bouts.length > 0 && (
        <section className="card">
          <h3 className="card__title">
            {locked ? "Approved segmentation" : "Review the segmentation"}
          </h3>
          <p className="muted">
            {bouts.length} bout{bouts.length === 1 ? "" : "s"} · {flaggedCount} flagged for review
            {locked && " · locked, no further corrections"}
          </p>
          <TimelineLegend />
          <div className="review-panel">
            <SessionTimeline bouts={bouts} activeBoutId={activeBoutId} onSelect={selectBout} />
            {session && (
              <SignalTraces
                sessionId={session.id}
                durationMs={timelineEndMs}
                activeBout={bouts.find((b) => b.id === activeBoutId) ?? null}
                pickedMs={pickedMs}
                onPick={handlePick}
              />
            )}
          </div>
          {bouts.length > 1 && (
            <div className="row review-order">
              <label htmlFor="bout-order">Order</label>
              <select
                id="bout-order"
                value={inTimeOrder ? "time" : "certainty"}
                onChange={(event) => setInTimeOrder(event.target.value === "time")}
              >
                <option value="certainty">Least certain first</option>
                <option value="time">As recorded</option>
              </select>
              {!locked && !inTimeOrder && (
                <span className="muted" role="note">
                  Sorted least-certain first, so the bouts most worth a second look come first.
                </span>
              )}
            </div>
          )}
          <table>
            <thead>
              <tr>
                <th>Task</th>
                <th>Start</th>
                <th>End</th>
                <th>Windows</th>
                <th>Confidence</th>
                <th>Status</th>
                {!locked && <th>Correct</th>}
              </tr>
            </thead>
            <tbody>
              {shownBouts.map((bout) => (
                <BoutRow
                  key={bout.id}
                  bout={bout}
                  allBouts={bouts}
                  calibratedTasks={calibratedTasks}
                  locked={locked}
                  onActivate={setActiveBoutId}
                  active={bout.id === activeBoutId}
                  pickedMs={pickedMs}
                  focusRequest={focusRequest?.boutId === bout.id ? focusRequest.count : null}
                  onCorrect={(boutId, op, value) => void handleCorrect(boutId, op, value)}
                />
              ))}
            </tbody>
          </table>
          {!locked && (
            <p className="muted">
              Relabel offers the tasks this participant is calibrated for. Split takes a
              time in seconds, or click the signals above where the movement changes. Merge joins two touching bouts of the same task. Approving locks the
              segmentation, with no further corrections after that.
            </p>
          )}
          {/* The approve control belongs *after* the bouts, not above them. It sat in the session
              card, which meant the operator met "Approve segmentation" before they had scrolled
              to a single bout -- on a product whose whole claim is that a human reviews the
              segmentation before any metric exists. Reading order is the cheapest way to make
              the order of operations obvious, and the only one that costs nothing to maintain. */}
          {session?.status === "segmented" && (
            <>
              <label className="row">
                <input
                  type="checkbox"
                  checked={allChecked}
                  onChange={(event) => setAllChecked(event.target.checked)}
                  disabled={busy}
                />
                I checked every bout, and excluded the parts that are none of the four movements
              </label>
              <p className="muted">
                Tick this only if it is true. After five such recordings, MyoLens learns from them
                to label this participant&rsquo;s next ones. You can approve without it.
              </p>
              {flaggedCount > 0 && (
                <p className="muted">
                  {flaggedCount === 1 ? "1 bout is" : `${flaggedCount} bouts are`} still flagged.
                  Approving accepts {flaggedCount === 1 ? "it" : "them"} as shown.
                </p>
              )}
              <button
                type="button"
                className="button"
                onClick={() => void handleApprove()}
                disabled={busy}
              >
                {phase === "approving" ? "Approving…" : "Approve segmentation"}
              </button>
            </>
          )}
        </section>
      )}

      {locked && session && <SessionResults sessionId={session.id} />}
    </div>
  );
}
