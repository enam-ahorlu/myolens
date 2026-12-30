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
import { ApiError, api, type Participant } from "../lib/api";
import { CardTitle } from "../components/CardTitle";
import { Icon } from "../components/Icon";
import { Loading } from "../components/Loading";
import { PageHeader } from "../components/PageHeader";
import { EMPTY_DRAFT, ParticipantFields, completed } from "../components/ParticipantFields";
import { RecentRecordings } from "../components/RecentRecordings";
import { describeParticipant } from "../lib/participants";
import { usePageTitle } from "../lib/pageTitle";

/** Below this many participants the whole list is visible at once, and a search box is clutter. */
const SEARCH_FROM = 6;

export function ParticipantsPage() {
  usePageTitle("Participants");
  const [participants, setParticipants] = useState<Participant[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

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

  const shown = (participants ?? []).filter((p) =>
    p.code.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <div className="page page--main-aside">
      <PageHeader title="Participants" icon="people">
        <p className="page-header__sub">Open a participant to calibrate, upload or review.</p>
      </PageHeader>
      <div className="stack">
        {participants && <RecentRecordings participants={participants} />}
        <section className="card">
          <CardTitle icon="people">My participants</CardTitle>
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
                  <span className="tile-icon">
                    <Icon name="person" />
                  </span>
                  <span className="people__text">
                    <Link to={`/participants/${p.id}`}>{p.code}</Link>
                    <span className="muted">{describeParticipant(p)}</span>
                  </span>
                  <Icon name="chevron" />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="card">
        <CardTitle icon="addPerson">Register a participant</CardTitle>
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
