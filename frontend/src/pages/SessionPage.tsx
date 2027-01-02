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
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ApiError,
  api,
  type BoutCorrection,
  type BoutCorrectionOut,
  type BoutOut,
  type ImportFormat,
  type SegmentationOut,
  type SessionOut,
  type UndoOut,
} from "../lib/api";
import { Loading } from "../components/Loading";
import { PageHeader } from "../components/PageHeader";
import { ConfirmDialog } from "../components/ConfirmDialog";
import type { SaveState } from "../components/CorrectionPanel";
import { MovementChoice } from "../components/MovementChoice";
import { RecordingSteps } from "../components/RecordingSteps";
import { RecordingUpload } from "../components/RecordingUpload";
import { ReviewWorkspace } from "../components/ReviewWorkspace";
import { SessionResults } from "../components/SessionResults";
import { ParticipantCrumb } from "../components/ParticipantCrumb";
import { SignalWarnings } from "../components/SignalWarnings";
import { SessionStatusChip } from "../components/SessionStatusChip";
import { Working } from "../components/Working";
import { formatDateTime, formatDuration } from "../lib/format";
import { PLACEMENT } from "../lib/montage";
import { usePageTitle } from "../lib/pageTitle";
import { applyReviewOrder, isUnchecked, taskName } from "../lib/review";
import { TASKS, TASK_LABEL, isTask, type Task } from "../lib/tasks";

/** What the reviewer is told once a change is saved. */
function describe(bout: BoutOut, correction: BoutCorrection): string {
  const at = `${(bout.start_ms / 1000).toFixed(2)} s`;
  switch (correction.op) {
    case "relabel":
      return `Saved. The bout at ${at} is now ${taskName(correction.task).toLowerCase()}.`;
    case "split":
      return `Saved. The bout at ${at} is now two.`;
    case "merge":
      return `Saved. The bout at ${at} is merged.`;
    case "exclude":
      return `Saved. The bout at ${at} is excluded as ${correction.reason}.`;
    case "restore":
      return `Saved. The bout at ${at} is back.`;
    default:
      return "Saved.";
  }
}

type Phase = "idle" | "segmenting" | "approving";

export function SessionPage() {
  const { participantId, sessionId } = useParams<{
    participantId: string;
    sessionId?: string;
  }>();
  const [phase, setPhase] = useState<Phase>("idle");
  const [session, setSession] = useState<SessionOut | null>(null);
  const [bouts, setBouts] = useState<BoutOut[]>([]);
  const [undo, setUndo] = useState<UndoOut | null>(null);
  const [save, setSave] = useState<SaveState>({ state: "idle", text: "" });
  const [asking, setAsking] = useState<"approve" | "rerun" | null>(null);
  // Changes go to the server one at a time, in the order they were made.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const correcting = useRef(false);
  const [calibratedTasks, setCalibratedTasks] = useState<string[]>([]);
  const [performed, setPerformed] = useState<Task[]>([...TASKS]);
  const [useChecked, setUseChecked] = useState(true);
  const [allChecked, setAllChecked] = useState(false);
  const navigate = useNavigate();
  // The recording this page already holds, so moving to its own address does not fetch it again.
  const loadedId = useRef<string | null>(null);
  // "unusable" stops a recording from being labelled; "none" only leaves some figures out.
  const [calibration, setCalibration] = useState<"ok" | "none" | "unusable">("ok");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const applySegmentation = useCallback((result: SegmentationOut) => {
    loadedId.current = result.session.id;
    setSession(result.session);
    setBouts(applyReviewOrder(result.bouts));
    setUndo(result.undo ?? null);
    setSave({ state: "idle", text: "" });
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

  // Said before the upload, because it decides which results the recording can give.
  useEffect(() => {
    if (sessionId || !participantId) return;
    let cancelled = false;
    api
      .getActiveCalibration(participantId)
      .then(({ ood_flag }) => {
        if (!cancelled) setCalibration(ood_flag ? "unusable" : "ok");
      })
      .catch((err: unknown) => {
        if (!cancelled && err instanceof ApiError && err.code === "not_calibrated") setCalibration("none");
      });
    return () => {
      cancelled = true;
    };
  }, [participantId, sessionId]);

  const busy = phase !== "idle";

  async function register(objectName: string, format: ImportFormat | null, code: string | null) {
    if (!participantId) return;
    setError(null);
    const created = await api.createSession(participantId, objectName, format, code);
    loadedId.current = created.id;
    setSession(created);
    // Give the recording its own address at once, so a refresh reopens it instead of losing it.
    navigate(`/participants/${participantId}/session/${created.id}`, { replace: true });
  }

  function applyCorrection(result: BoutCorrectionOut) {
    setBouts((prev) => {
      const kept = prev.filter((b) => !result.removed_bout_ids.includes(b.id));
      for (const updated of result.bouts) {
        const index = kept.findIndex((b) => b.id === updated.id);
        if (index >= 0) kept[index] = updated;
        else kept.push(updated);
      }
      return applyReviewOrder(kept);
    });
    setUndo(result.undo ?? null);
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

  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = queue.current.then(work);
    queue.current = result.catch(() => undefined);
    return result;
  }

  /** Save one change to the bouts. A second press while it is on its way does nothing. */
  async function saveChange(work: () => Promise<BoutCorrectionOut>, done: string) {
    if (correcting.current) return null;
    correcting.current = true;
    setNotice(null);
    setSave({ state: "saving", text: "Saving…" });
    try {
      const result = await enqueue(work);
      applyCorrection(result);
      setSave({ state: "saved", text: done });
      return result;
    } catch (err) {
      const why = err instanceof ApiError ? err.message : "Please try again.";
      setSave({ state: "failed", text: `Not saved. ${why}` });
      return null;
    } finally {
      correcting.current = false;
    }
  }

  async function handleCorrect(bout: BoutOut, correction: BoutCorrection) {
    if (!session) return null;
    if (correction.op !== "check" && correction.op !== "uncheck") {
      return saveChange(
        () => api.correctBout(session.id, bout.id, correction),
        describe(bout, correction),
      );
    }
    // Shown at once, because a reviewer working down the list should never wait for a tick.
    if (correcting.current) return null;
    const mark = (checked: boolean) =>
      setBouts((prev) => prev.map((b) => (b.id === bout.id ? { ...b, checked } : b)));
    mark(correction.op === "check");
    try {
      await enqueue(() => api.correctBout(session.id, bout.id, correction));
    } catch (err) {
      mark(bout.checked);
      const why = err instanceof ApiError ? err.message : "Please try again.";
      setSave({
        state: "failed",
        text: `The mark on the bout at ${(bout.start_ms / 1000).toFixed(2)} s was not saved. ${why}`,
      });
    }
    return null;
  }

  async function handleUndo() {
    if (!session || !undo) return null;
    return saveChange(() => api.undoCorrection(session.id), `Undone: ${undo.op}.`);
  }

  async function handleApprove() {
    if (!session) return;
    setAsking(null);
    setError(null);
    setNotice(null);
    try {
      setPhase("approving");
      await queue.current;
      const updated = await api.approveSession(session.id, allChecked && unchecked === 0);
      setSession(updated);
      setNotice("Segmentation approved. Metrics and export can now be computed.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Approval failed. Please try again.");
    } finally {
      setPhase("idle");
    }
  }

  const unchecked = bouts.filter(isUnchecked).length;
  const openFlags = bouts.filter((b) => b.flagged && isUnchecked(b)).length;
  const recordedAt = session?.created_at ? formatDateTime(session.created_at) : null;
  const limitedTo =
    session?.performed_tasks && session.performed_tasks.length < TASKS.length
      ? session.performed_tasks
      : null;
  // Once labelled there is often nothing to say here beyond what the page header says.
  const ownPeak =
    session != null && session.status !== "uploaded" && session.calibration_version === null;
  const needsCard =
    session?.status === "uploaded" ||
    ownPeak ||
    (session?.learned_from ?? 0) > 0 ||
    session?.converted === true ||
    (session?.signal_warnings?.length ?? 0) > 0;
  const locked = session?.status === "approved";
  usePageTitle(recordedAt ? `Session, uploaded ${recordedAt}` : "Upload a session");

  return (
    <div className={
        bouts.length > 0 ? "page page--wide" : session || sessionId ? "page" : "page page--main-aside"
      }>
      <PageHeader
        title={recordedAt ? `Session, uploaded ${recordedAt}` : "Session"}
        crumb={participantId && <ParticipantCrumb participantId={participantId} />}
        facts={
          session
            ? [
                ...(session.code ? [{ label: "File", value: session.code }] : []),
                { label: "Length", value: formatDuration(session.duration_seconds) },
                { label: "Samples", value: session.sample_count.toLocaleString("en-GB") },
                ...(session.window_count != null
                  ? [{ label: "Windows", value: session.window_count }]
                  : []),
                { label: "Status", value: <SessionStatusChip status={session.status} /> },
              ]
            : undefined
        }
        steps={
          <RecordingSteps
            calibrated={!ownPeak && (sessionId !== undefined || calibration !== "none")}
            current={
              session?.status === "approved"
                ? "Results"
                : session?.status === "segmented"
                  ? "Review"
                  : !sessionId && calibration === "unusable"
                    ? "Calibrate"
                    : "Upload"
            }
          />
        }
      >
        {session ? (
          limitedTo && (
            <p className="page-header__sub">
              Limited to: {limitedTo.map((t) => (isTask(t) ? TASK_LABEL[t] : t)).join(", ")}
            </p>
          )
        ) : (
          <p className="page-header__sub">Upload a recording, let MyoLens label it, then check it.</p>
        )}
      </PageHeader>

      {error && (
        <p role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}

      {sessionId && !session && !error && (
        <section className="card">
          <Loading what="this recording" lines={6} />
        </section>
      )}

      {!sessionId && calibration === "none" && (
        <section className="card notice">
          <h2 className="card__title">No calibration yet</h2>
          <p>
            You can go on without one. MyoLens then measures each muscle against its own peak in the
            recording, and shows co-contraction and time active only if the recording holds all four
            movements.
          </p>
          <Link className="button button--secondary" to={`/participants/${participantId}/calibration`}>
            Calibrate first instead
          </Link>
        </section>
      )}

      {!sessionId && calibration === "unusable" && (
        <section className="card notice">
          <h2 className="card__title">Calibrate first</h2>
          <p>
            This participant’s calibration could not be used, so their signal needs another look
            before a session is labelled.
          </p>
          <Link className="button" to={`/participants/${participantId}/calibration`}>
            Go to calibration
          </Link>
        </section>
      )}

      {/* Reopening a recording is for reviewing it. Uploading another belongs on its own route. */}
      {!sessionId && (
        <section className="card">
          <h2 className="card__title">Upload a recording</h2>
          <p className="muted">
            One continuous recording, up to ten minutes. Next, MyoLens finds the movements in it for
            you to check. You can choose several files at once.
          </p>
          {participantId && (
            <RecordingUpload
              kind="session"
              participantId={participantId}
              label="Session recording CSV"
              register={register}
            />
          )}
        </section>
      )}

      {!sessionId && !session && (
        <section className="card">
          <h2 className="card__title">What the file needs</h2>
          <p>
            A CSV with one column for each of these nine muscles, recorded at 1500 to 4000 samples a
            second. If your equipment names or orders them differently, you say which is which after
            choosing the file. <Link to="/help">More about the file</Link>
          </p>
          <ul aria-label="Muscles" className="tags">
            {PLACEMENT.map(({ channel }) => (
              <li key={channel}>{channel}</li>
            ))}
          </ul>
        </section>
      )}

      {session && needsCard && (
        <section className="card">
          {session.status === "uploaded" && <h2 className="card__title">Find the movements</h2>}
          <SignalWarnings warnings={session.signal_warnings} />
          {session.converted && (
            <p className="muted">
              Converted from your equipment’s export to the layout MyoLens works in.
            </p>
          )}
          {session.signal_check === "unfamiliar" && (
            <p role="alert">
              This signal differs from the recordings the models learned from. Check every bout, and
              check the electrodes before recording again.
            </p>
          )}
          {ownPeak && (
            <p className="muted">
              Labelled without a calibration, so each muscle is measured against its own peak here.
              {session.signal_check === "not_checked" &&
                " MyoLens could not check whether the signal looks as expected, because that needs both walking and sit to stand."}
            </p>
          )}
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
                onClick={() => setAsking("rerun")}
                disabled={busy}
              >
                {phase === "segmenting" ? "Working…" : "Run again without them"}
              </button>
            </>
          )}
          {session.status === "uploaded" && (
            <>
              <MovementChoice
                performed={performed}
                onPerformed={setPerformed}
                useChecked={useChecked}
                onUseChecked={setUseChecked}
                disabled={busy}
              />
              <button
                type="button"
                className="button"
                onClick={() => void handleSegment(performed, useChecked)}
                disabled={busy || performed.length === 0}
              >
                {phase === "segmenting" ? "Working…" : "Find the movements"}
              </button>
              {phase === "segmenting" && <Working seconds={session.duration_seconds} />}
            </>
          )}
        </section>
      )}

      {bouts.length > 0 && (
        <section className="card">
          <h2 className="card__title">
            {locked ? "Approved segmentation" : "Review the segmentation"}
          </h2>
          <p className="muted">
            {bouts.length} bout{bouts.length === 1 ? "" : "s"}
            {locked ? " · locked, no further corrections" : ` · ${openFlags} flagged and not checked`}
          </p>
          {session && (
            <ReviewWorkspace
              sessionId={session.id}
              bouts={bouts}
              calibratedTasks={calibratedTasks}
              ownPeak={ownPeak}
              locked={locked}
              undo={undo}
              save={save}
              onCorrect={handleCorrect}
              onUndo={handleUndo}
            />
          )}
          {/* The approve control belongs *after* the bouts, not above them. It sat in the session
              card, which meant the operator met "Approve segmentation" before they had scrolled
              to a single bout -- on a product whose whole claim is that a human reviews the
              segmentation before any metric exists. Reading order is the cheapest way to make
              the order of operations obvious, and the only one that costs nothing to maintain. */}
          {session?.status === "segmented" && (
            <div className="review__approve">
              <label className="row">
                <input
                  type="checkbox"
                  checked={allChecked && unchecked === 0}
                  onChange={(event) => setAllChecked(event.target.checked)}
                  disabled={busy || unchecked > 0}
                  aria-describedby="all-checked-hint"
                />
                I checked every bout, and excluded the parts that are none of the four movements
              </label>
              <p className="muted" id="all-checked-hint">
                {unchecked > 0 && `Available once every bout is marked as checked (${unchecked} to go). `}
                After five such recordings, MyoLens learns from them to label this
                participant&rsquo;s next ones. You can approve without it.
              </p>
              <button
                type="button"
                className="button"
                onClick={() => setAsking("approve")}
                disabled={busy}
              >
                {phase === "approving" ? "Approving…" : "Approve segmentation"}
              </button>
            </div>
          )}
        </section>
      )}

      {asking === "approve" && (
        <ConfirmDialog
          title="Approve this segmentation?"
          confirmLabel="Approve and lock"
          cancelLabel="Keep reviewing"
          onConfirm={() => void handleApprove()}
          onCancel={() => setAsking(null)}
        >
          <p>
            This locks {bouts.length === 1 ? "the bout" : `all ${bouts.length} bouts`} and computes
            the results from them. It cannot be undone.
          </p>
          {unchecked > 0 && (
            <p>
              <strong>
                {unchecked} {unchecked === 1 ? "bout is" : "bouts are"} not marked as checked
                {openFlags > 0 && `, ${openFlags} of them flagged`}.
              </strong>{" "}
              Approving accepts {unchecked === 1 ? "it" : "them"} as shown.
            </p>
          )}
        </ConfirmDialog>
      )}
      {asking === "rerun" && session && (
        <ConfirmDialog
          title="Run the segmentation again?"
          confirmLabel="Replace the bouts"
          cancelLabel="Keep these bouts"
          danger
          onConfirm={() => {
            setAsking(null);
            void handleSegment(session.performed_tasks ?? performed, false);
          }}
          onCancel={() => setAsking(null)}
        >
          <p>
            This replaces all {bouts.length} bouts, with every correction and checked mark you made
            on them. It cannot be undone.
          </p>
        </ConfirmDialog>
      )}

      {locked && session && <SessionResults sessionId={session.id} participantId={session.participant_id} />}
      {session && <p className="muted">Session {session.id}</p>}
    </div>
  );
}
