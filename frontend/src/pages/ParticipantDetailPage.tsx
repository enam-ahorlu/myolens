/**
 * One participant: the record itself, plus edit (PATCH) and delete (DELETE) -- the two
 * frozen-surface routes (§10) that had backend support but no screen. Editing reuses the same
 * field set as registration (`ParticipantsPage`'s create form); delete asks first, naming the
 * participant and what goes with them, since it cannot be undone from here.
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
import { CalibrationTiles } from "../components/CalibrationTiles";
import { CardTitle } from "../components/CardTitle";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Icon } from "../components/Icon";
import { MovementStrip } from "../components/MovementStrip";
import { Loading } from "../components/Loading";
import { PageHeader } from "../components/PageHeader";
import { SessionStatusChip } from "../components/SessionStatusChip";
import { SortHeader, type Sort } from "../components/SortHeader";
import { AGE_BANDS, SEXES, SIDES, describeParticipant, formatBand } from "../lib/participants";
import { formatDateTime, formatDuration } from "../lib/format";
import { usePageTitle } from "../lib/pageTitle";

export function ParticipantDetailPage() {
  const { participantId } = useParams<{ participantId: string }>();
  const navigate = useNavigate();
  const [participant, setParticipant] = useState<Participant | null>(null);
  usePageTitle(participant ? `Participant ${participant.code}` : "Participant");
  const [error, setError] = useState<string | null>(null);
  const [calibration, setCalibration] = useState<CalibrationOut | null>(null);
  const [neverCalibrated, setNeverCalibrated] = useState(false);
  const [sessions, setSessions] = useState<SessionOut[] | null>(null);

  const [sessionsFailed, setSessionsFailed] = useState(false);
  const [sort, setSort] = useState<Sort<"created_at" | "duration_seconds">>({
    by: "created_at",
    down: true,
  });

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
  const [askingDelete, setAskingDelete] = useState(false);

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
      .catch(() => setSessionsFailed(true));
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
    setAskingDelete(false);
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

  const ordered = [...(sessions ?? [])].sort(
    (a, b) => (a[sort.by] < b[sort.by] ? -1 : a[sort.by] > b[sort.by] ? 1 : 0) * (sort.down ? -1 : 1),
  );
  const needsCalibration = neverCalibrated || calibration?.ood_flag === true;

  const allParticipants = (
    <p className="crumb">
      <Link to="/">
        <Icon name="back" size={16} /> All participants
      </Link>
    </p>
  );

  return (
    <div className="page">
      {!participant && <PageHeader title="Participant" icon="person" crumb={allParticipants} />}
      {error && (
        <p role="alert">
          {error}
        </p>
      )}
      {!participant && !error && <Loading what="this participant" />}
      {participant && !editing && (
        <>
          <PageHeader
            title={participant.code}
            icon="person"
            crumb={allParticipants}
            actions={
              <>
                <Link
                  className={needsCalibration ? "button" : "button button--secondary"}
                  to={`/participants/${participant.id}/calibration`}
                >
                  <Icon name="dial" /> Calibration
                </Link>
                <Link
                  className={needsCalibration ? "button button--secondary" : "button"}
                  to={`/participants/${participant.id}/session`}
                >
                  <Icon name="upload" /> Upload a session
                </Link>
              </>
            }
          >
            <p className="page-header__sub">{describeParticipant(participant)}</p>
          </PageHeader>
          {participant.notes && (
            <section className="card">
              <CardTitle icon="edit">Notes</CardTitle>
              <p>{participant.notes}</p>
            </section>
          )}
          <section className="card">
            <CardTitle icon="dial">Calibration</CardTitle>
            {neverCalibrated && (
              <p>Start with a calibration. MyoLens cannot find the movements in a session without one.</p>
            )}
            {calibration?.ood_flag && (
              <p>The current calibration cannot be used. Upload a new one first.</p>
            )}
            <CalibrationTiles perTask={calibration?.per_task} />
          </section>
          <section className="card">
            <CardTitle icon="wave">Recordings</CardTitle>
            {sessionsFailed ? (
              <p role="alert">Could not load the recordings. Reload the page to try again.</p>
            ) : !sessions ? (
              <Loading what="recordings" />
            ) : sessions.length === 0 ? (
              <div className="empty">
                <span className="tile-icon tile-icon--large">
                  <Icon name="wave" size={24} />
                </span>
                <p>No recordings yet.</p>
                <p className="muted">
                  {needsCalibration
                    ? "Calibrate first, then upload a session."
                    : "Upload a session, and MyoLens finds the movements in it."}
                </p>
              </div>
            ) : (
              <table className="table--roomy">
                <thead>
                  <tr>
                    <SortHeader column="created_at" sort={sort} onSort={setSort}>
                      Uploaded
                    </SortHeader>
                    <th className="cell--spare cell--strip">Movements</th>
                    <SortHeader
                      column="duration_seconds"
                      sort={sort}
                      onSort={setSort}
                      className="cell--spare num"
                    >
                      Duration
                    </SortHeader>
                    <th>Status</th>
                    <th>
                      <span className="visually-hidden">Open</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {ordered.map((session) => (
                    <tr key={session.id}>
                      <td>{formatDateTime(session.created_at)}</td>
                      <td className="cell--spare cell--strip">
                        {session.status !== "uploaded" && <MovementStrip sessionId={session.id} />}
                      </td>
                      <td className="cell--spare num">{formatDuration(session.duration_seconds)}</td>
                      <td>
                        <SessionStatusChip status={session.status} />
                      </td>
                      <td className="cell--end">
                        <Link to={`/participants/${participant.id}/session/${session.id}`}>
                          Open <Icon name="chevron" size={14} />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          <div className="row">
            <button type="button" className="button button--quiet" onClick={startEditing}>
              <Icon name="edit" size={16} /> Edit
            </button>
            <button
              type="button"
              className="button button--quiet button--quiet-danger"
              onClick={() => setAskingDelete(true)}
              disabled={deleting}
            >
              <Icon name="bin" size={16} /> {deleting ? "Deleting…" : "Delete"}
            </button>
          </div>
          {deleteError && <p role="alert">{deleteError}</p>}
        </>
      )}
      {participant && askingDelete && (
        <ConfirmDialog
          title={`Delete ${participant.code}?`}
          confirmLabel={`Delete ${participant.code}`}
          cancelLabel="Keep this participant"
          danger
          onConfirm={() => void handleDelete()}
          onCancel={() => setAskingDelete(false)}
        >
          <p>
            {participant.code}
            {ordered.length > 0 &&
              `, with ${ordered.length === 1 ? "1 recording" : `${ordered.length} recordings`},`}{" "}
            will no longer be reachable. You cannot undo this from the app.
          </p>
        </ConfirmDialog>
      )}
      {participant && editing && (
        <>
          <PageHeader title={`Edit ${participant.code}`} icon="edit" crumb={allParticipants} />
          <section className="card">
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
        </>
      )}
    </div>
  );
}
