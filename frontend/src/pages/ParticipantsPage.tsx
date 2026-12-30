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
import { ApiError, api, type AffectedSide, type AgeBand, type Participant, type Sex } from "../lib/api";
import { CardTitle } from "../components/CardTitle";
import { Icon } from "../components/Icon";
import { Loading } from "../components/Loading";
import { PageHeader } from "../components/PageHeader";
import { RecentRecordings } from "../components/RecentRecordings";
import { AGE_BANDS, SEXES, SIDES, describeParticipant, formatBand } from "../lib/participants";
import { usePageTitle } from "../lib/pageTitle";

/** Below this many participants the whole list is visible at once, and a search box is clutter. */
const SEARCH_FROM = 6;

export function ParticipantsPage() {
  usePageTitle("Participants");
  const [participants, setParticipants] = useState<Participant[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [search, setSearch] = useState("");

  const [code, setCode] = useState("");
  const [ageBand, setAgeBand] = useState<AgeBand | "">("");
  const [sex, setSex] = useState<Sex | "">("");
  const [side, setSide] = useState<AffectedSide | "">("");
  const [notes, setNotes] = useState("");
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
    if (!ageBand || !sex || !side) return;
    setFormError(null);
    setSubmitting(true);
    try {
      await api.createParticipant({ code, age_band: ageBand, sex, affected_side: side, notes });
      setCode("");
      setAgeBand("");
      setSex("");
      setSide("");
      setNotes("");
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
          <label htmlFor="code">Code</label>
          <input
            id="code"
            required
            placeholder="e.g. P-014, never a name"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <label htmlFor="age-band">Age band</label>
          <select
            id="age-band"
            required
            value={ageBand}
            onChange={(e) => setAgeBand(e.target.value as AgeBand)}
          >
            <option value="" disabled>
              Choose…
            </option>
            {AGE_BANDS.map((band) => (
              <option key={band} value={band}>
                {formatBand(band)}
              </option>
            ))}
          </select>
          <label htmlFor="sex">Sex</label>
          <select id="sex" required value={sex} onChange={(e) => setSex(e.target.value as Sex)}>
            <option value="" disabled>
              Choose…
            </option>
            {SEXES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <label htmlFor="side">Affected side</label>
          <select
            id="side"
            required
            value={side}
            onChange={(e) => setSide(e.target.value as AffectedSide)}
          >
            <option value="" disabled>
              Choose…
            </option>
            {SIDES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <label htmlFor="notes">Notes (optional)</label>
          <textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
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
