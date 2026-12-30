/**
 * One participant: the record itself, plus edit (PATCH) and delete (DELETE) -- the two
 * frozen-surface routes (§10) that had backend support but no screen. Editing reuses the same
 * field set as registration (`ParticipantsPage`'s create form); delete asks for confirmation
 * once via the platform's own dialog, since undoing a wrong participant delete isn't possible
 * from here and a silent one-click delete would be a bad trade for that.
 */

import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ApiError,
  api,
  type AffectedSide,
  type AgeBand,
  type CalibrationOut,
  type Participant,
  type SessionOut,
  type Sex,
} from "../lib/api";
import { CalibrationStatusBadge } from "./CalibrationPage";
import { SessionStatusChip } from "../components/SessionStatusChip";
import { AGE_BANDS, SEXES, SIDES, describeParticipant, formatBand } from "../lib/participants";
import { TASKS, TASK_LABEL } from "../lib/tasks";

export function ParticipantDetailPage() {
  const { participantId } = useParams<{ participantId: string }>();
  const navigate = useNavigate();
  const [participant, setParticipant] = useState<Participant | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [calibration, setCalibration] = useState<CalibrationOut | null>(null);
  const [neverCalibrated, setNeverCalibrated] = useState(false);
  const [sessions, setSessions] = useState<SessionOut[]>([]);

  const [editing, setEditing] = useState(false);
  const [code, setCode] = useState("");
  const [ageBand, setAgeBand] = useState<AgeBand>("30_44");
  const [sex, setSex] = useState<Sex>("undisclosed");
  const [side, setSide] = useState<AffectedSide>("none");
  const [notes, setNotes] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!participantId) return;
    api
      .getParticipant(participantId)
      .then(setParticipant)
      .catch((err: unknown) =>
        setError(err instanceof ApiError ? err.message : "Could not load this participant."),
      );
    // B3: the four per-task calibration badges, so a clinician can see calibration readiness
    // without leaving the participant page. A brand-new participant has none yet -- that's
    // "not_calibrated", not a failure to report, same treatment as CalibrationPage gives it.
    api
      .getActiveCalibration(participantId)
      .then(setCalibration)
      .catch((err: unknown) => {
        setCalibration(null);
        // Only this code means there is none; a failed request must not claim that.
        setNeverCalibrated(err instanceof ApiError && err.code === "not_calibrated");
      });
    // The recordings already made for this participant. Without this list a session could only
    // be seen in the tab that created it: nothing on the frozen surface used to yield a session
    // id, so closing the tab lost the segmentation and every correction made to it.
    api
      .listParticipantSessions(participantId)
      .then(setSessions)
      .catch(() => setSessions([]));
  }, [participantId]);

  function startEditing() {
    if (!participant) return;
    setCode(participant.code);
    setAgeBand(participant.age_band);
    setSex(participant.sex);
    setSide(participant.affected_side);
    setNotes(participant.notes);
    setSaveError(null);
    setEditing(true);
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (!participantId) return;
    setSaveError(null);
    setSaving(true);
    try {
      const updated = await api.editParticipant(participantId, {
        code,
        age_band: ageBand,
        sex,
        affected_side: side,
        notes,
      });
      setParticipant(updated);
      setEditing(false);
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : "Could not save these changes.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!participantId) return;
    if (!window.confirm("Delete this participant? This cannot be undone.")) return;
    setDeleteError(null);
    setDeleting(true);
    try {
      await api.deleteParticipant(participantId);
      navigate("/");
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : "Could not delete this participant.");
      setDeleting(false);
    }
  }

  const needsCalibration = neverCalibrated || calibration?.ood_flag === true;

  return (
    <div className="page">
      <p className="crumb">
        <Link to="/">&larr; All participants</Link>
      </p>
      {error && (
        <p role="alert">
          {error}
        </p>
      )}
      {!participant && !error && <p className="muted">Loading…</p>}
      {participant && !editing && (
        <section className="card">
          <h2 className="card__title">{participant.code}</h2>
          <p className="muted">
            {describeParticipant(participant)}
          </p>
          {participant.notes && <p>{participant.notes}</p>}
          <div className="row participant__calibration" aria-label="Calibration status">
            {TASKS.map((task) => {
              const summary = calibration?.per_task[task];
              return (
                <span key={task} className="row" style={{ gap: "var(--space-2)" }}>
                  <span className="muted">{TASK_LABEL[task]}</span>
                  <CalibrationStatusBadge status={summary ? summary.status : "not_attempted"} />
                </span>
              );
            })}
          </div>
          {neverCalibrated && (
            <p>Start with a calibration. A session cannot be segmented without one.</p>
          )}
          {calibration?.ood_flag && (
            <p>Segmentation is refused on the current calibration. Upload a new one first.</p>
          )}
          <div className="row">
            <Link
              className={needsCalibration ? "button" : "button button--secondary"}
              to={`/participants/${participant.id}/calibration`}
            >
              Calibration
            </Link>
            <Link
              className={needsCalibration ? "button button--secondary" : "button"}
              to={`/participants/${participant.id}/session`}
            >
              Upload a session
            </Link>
          </div>
          {sessions.length > 0 && (
            <>
              <h3 className="card__section">Recordings</h3>
              <table>
                <thead>
                  <tr>
                    <th>Uploaded</th>
                    <th>Duration</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((session) => (
                    <tr key={session.id}>
                      <td>{new Date(session.created_at).toLocaleString()}</td>
                      <td>{session.duration_seconds.toFixed(1)}s</td>
                      <td>
                        <SessionStatusChip status={session.status} />
                      </td>
                      <td>
                        <Link to={`/participants/${participant.id}/session/${session.id}`}>
                          Open &rarr;
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          <div className="row card__actions">
            <button type="button" className="link-button" onClick={startEditing}>
              Edit
            </button>
            <button
              type="button"
              className="link-button link-button--danger"
              onClick={() => void handleDelete()}
              disabled={deleting}
            >
              {deleting ? "Deleting…" : "Delete"}
            </button>
          </div>
          {deleteError && (
            <p role="alert">
              {deleteError}
            </p>
          )}
        </section>
      )}
      {participant && editing && (
        <section className="card">
          <h2 className="card__title">Edit {participant.code}</h2>
          <form onSubmit={(event) => void handleSave(event)}>
            <label htmlFor="edit-code">Code</label>
            <input id="edit-code" required value={code} onChange={(e) => setCode(e.target.value)} />
            <label htmlFor="edit-age-band">Age band</label>
            <select
              id="edit-age-band"
              value={ageBand}
              onChange={(e) => setAgeBand(e.target.value as AgeBand)}
            >
              {AGE_BANDS.map((band) => (
                <option key={band} value={band}>
                  {formatBand(band)}
                </option>
              ))}
            </select>
            <label htmlFor="edit-sex">Sex</label>
            <select id="edit-sex" value={sex} onChange={(e) => setSex(e.target.value as Sex)}>
              {SEXES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <label htmlFor="edit-side">Affected side</label>
            <select id="edit-side" value={side} onChange={(e) => setSide(e.target.value as AffectedSide)}>
              {SIDES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <label htmlFor="edit-notes">Notes</label>
            <textarea id="edit-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
            {saveError && (
              <p role="alert">
                {saveError}
              </p>
            )}
            <div className="row">
              <button type="submit" disabled={saving}>
                {saving ? "Saving…" : "Save changes"}
              </button>
              <button
                type="button"
                className="link-button"
                onClick={() => setEditing(false)}
                disabled={saving}
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
