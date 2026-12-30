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
  api,
  type BoutCorrection,
  type BoutCorrectionOut,
  type BoutOut,
  type SegmentationOut,
  type SessionOut,
  type UndoOut,
} from "../lib/api";
import { CardTitle } from "../components/CardTitle";
import { FilePicker } from "../components/FilePicker";
import { PageHeader } from "../components/PageHeader";
import { ConfirmDialog } from "../components/ConfirmDialog";
import type { SaveState } from "../components/CorrectionPanel";
import { PLACEMENT } from "../components/PlacementGuide";
import { ReviewWorkspace } from "../components/ReviewWorkspace";
import { SessionResults } from "../components/SessionResults";
import { ParticipantCrumb } from "../components/ParticipantCrumb";
import { SignalWarnings } from "../components/SignalWarnings";
import { SessionStatusChip } from "../components/SessionStatusChip";
import { formatDateTime } from "../lib/format";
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
  // Once segmented there is often nothing to say here beyond what the page header says.
  const needsCard =
    session?.status === "uploaded" ||
    (session?.learned_from ?? 0) > 0 ||
    (session?.signal_warnings?.length ?? 0) > 0;
  const locked = session?.status === "approved";
  usePageTitle(recordedAt ? `Session, uploaded ${recordedAt}` : "Upload a session");

  return (
    <div className={
        bouts.length > 0 ? "page page--wide" : session || sessionId ? "page" : "page page--main-aside"
      }>
      <PageHeader
        title={recordedAt ? `Session, uploaded ${recordedAt}` : "Session"}
        icon="wave"
        crumb={participantId && <ParticipantCrumb participantId={participantId} />}
        actions={session && <SessionStatusChip status={session.status} />}
      >
        {session ? (
          <p className="page-header__sub">
            {session.duration_seconds.toFixed(1)} s
            {limitedTo &&
              ` · limited to: ${limitedTo.map((t) => (isTask(t) ? TASK_LABEL[t] : t)).join(", ")}`}
            {` · ${session.sample_count.toLocaleString("en-GB")} samples`}
            {session.window_count != null && ` · ${session.window_count} windows`}
          </p>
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

      {/* Reopening a recording is for reviewing it. Uploading another belongs on its own route. */}
      {!sessionId && (
        <section className="card">
          <CardTitle icon="upload">Upload a recording</CardTitle>
          <p className="muted">
            A raw sEMG recording CSV, up to ten minutes, matching the nine-channel montage. Once
            registered you can run automatic segmentation on it.
          </p>
          <form onSubmit={(event) => void handleUpload(event)}>
            <FilePicker
              id="session-file"
              label="Session recording CSV"
              file={file}
              onChoose={setFile}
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

      {!sessionId && !session && (
        <section className="card">
          <CardTitle icon="file">What the file needs</CardTitle>
          <p>
            One column for each of these nine muscles, named the same way, recorded at 1920 Hz in
            millivolts.
          </p>
          <ul aria-label="Muscles" className="tags">
            {PLACEMENT.map(({ channel }) => (
              <li key={channel}>sEMG: {channel}</li>
            ))}
          </ul>
        </section>
      )}

      {session && needsCard && (
        <section className="card">
          {session.status === "uploaded" && <CardTitle icon="layers">Find the movements</CardTitle>}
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
                onClick={() => setAsking("rerun")}
                disabled={busy}
              >
                {phase === "segmenting" ? "Segmenting…" : "Run again without them"}
              </button>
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
          <CardTitle icon="layers">
            {locked ? "Approved segmentation" : "Review the segmentation"}
          </CardTitle>
          <p className="muted">
            {bouts.length} bout{bouts.length === 1 ? "" : "s"}
            {locked ? " · locked, no further corrections" : ` · ${openFlags} flagged and not checked`}
          </p>
          {session && (
            <ReviewWorkspace
              sessionId={session.id}
              bouts={bouts}
              calibratedTasks={calibratedTasks}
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

      {locked && session && <SessionResults sessionId={session.id} />}
      {session && <p className="muted">Session {session.id}</p>}
    </div>
  );
}
