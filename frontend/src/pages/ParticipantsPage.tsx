/**
 * Participants (B1/B2): list the calling clinician's own participants (A3 -- the backend scopes
 * this, not this component) and register a new one.
 *
 * The code field is deliberately unlabelled as anything but "code" -- `app.domain.participants`
 * rejects a name-shaped value, and the placeholder here says so before a clinician finds out
 * from a 422.
 */

import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ApiError, api, type Participant, type SessionOut } from "../lib/api";
import { DataDownload } from "../components/DataDownload";
import { Icon } from "../components/Icon";
import { Loading } from "../components/Loading";
import { PageHeader } from "../components/PageHeader";
import { EMPTY_DRAFT, ParticipantFields, completed } from "../components/ParticipantFields";
import { RecentRecordings } from "../components/RecentRecordings";
import { formatDuration } from "../lib/format";
import { describeParticipant } from "../lib/participants";
import { usePageTitle } from "../lib/pageTitle";

/** Below this many participants the whole list is visible at once, and a search box is clutter. */
const SEARCH_FROM = 6;

function countRecordings(participant: Participant, sessions: SessionOut[]): string {
  const count = sessions.filter((s) => s.participant_id === participant.id).length;
  return `${count} ${count === 1 ? "recording" : "recordings"}`;
}

export function ParticipantsPage() {
  usePageTitle("Participants");
  const [participants, setParticipants] = useState<Participant[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [sessions, setSessions] = useState<SessionOut[] | null>(null);
  const [search, setSearch] = useState("");

  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function refresh() {
    try {
      setParticipants(await api.listParticipants());
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Could not load participants.");
    }
  }

  useEffect(() => {
    void refresh();
    let cancelled = false;
    api
      .listMySessions()
      .then((result) => {
        if (!cancelled) setSessions(result);
      })
      // The participants list still leads to every recording.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    // The form marks these as required. This is for the type checker.
    const input = completed(draft);
    if (!input) return;
    setFormError(null);
    setSubmitting(true);
    try {
      await api.createParticipant(input);
      setDraft(EMPTY_DRAFT);
      await refresh();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Could not register the participant.");
    } finally {
      setSubmitting(false);
    }
  }

  const approved = (sessions ?? []).filter((s) => s.status === "approved");
  const shown = (participants ?? []).filter((p) =>
    p.code.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <div className="page page--main-aside">
      <PageHeader
        title="Participants"
        facts={
          participants && sessions && sessions.length > 0
            ? [
                { label: "Participants", value: participants.length },
                { label: "Recordings", value: sessions.length },
                { label: "To review", value: sessions.filter((s) => s.status !== "approved").length },
                {
                  label: "Recorded",
                  value: formatDuration(sessions.reduce((sum, s) => sum + s.duration_seconds, 0)),
                },
              ]
            : undefined
        }
      >
        <p className="page-header__sub">Open a participant to calibrate, upload or review.</p>
      </PageHeader>
      <div className="stack">
        {participants && sessions && (
          <RecentRecordings participants={participants} sessions={sessions} />
        )}
        <section className="card">
          <h2 className="card__title">My participants</h2>
          {loadError && (
            <p role="alert">
              {loadError}
            </p>
          )}
          {participants === null && !loadError && <Loading what="participants" />}
          {participants?.length === 0 && (
            <div className="empty">
              <span className="tile-icon tile-icon--large">
                <Icon name="addPerson" size={24} />
              </span>
              <p>No participants registered yet.</p>
              <p className="muted">Register the first one with the form on this page.</p>
            </div>
          )}
          {participants && participants.length >= SEARCH_FROM && (
            <div className="field">
              <label htmlFor="participant-search">Find by code</label>
              <input
                id="participant-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          )}
          {participants && participants.length > 0 && shown.length === 0 && (
            <p className="muted">No participant code contains &ldquo;{search.trim()}&rdquo;.</p>
          )}
          {shown.length > 0 && (
            <ul aria-label="Participants" className="people">
              {shown.map((p) => (
                <li key={p.id}>
                  <span className="people__text people__text--row">
                    <Link to={`/participants/${p.id}`}>{p.code}</Link>
                    <span className="muted">{describeParticipant(p)}</span>
                    {sessions && <span className="muted">{countRecordings(p, sessions)}</span>}
                  </span>
                  <Icon name="chevron" />
                </li>
              ))}
            </ul>
          )}
          {approved.length > 0 && (
            <>
              <h3 className="card__section">Data from all approved recordings</h3>
              <p className="muted">
                For a spreadsheet or statistics program. Strength is a percentage of each
                participant&rsquo;s own calibration, so it does not show who is stronger.
              </p>
              <DataDownload sessions={approved} name="all" />
            </>
          )}
        </section>
      </div>

      <section className="card">
        <h2 className="card__title">Register a participant</h2>
        <form onSubmit={handleCreate}>
          <ParticipantFields draft={draft} onChange={setDraft} />
          {formError && (
            <p role="alert">
              {formError}
            </p>
          )}
          <button type="submit" disabled={submitting}>
            {submitting ? "Registering…" : "Register participant"}
          </button>
        </form>
      </section>
    </div>
  );
}
