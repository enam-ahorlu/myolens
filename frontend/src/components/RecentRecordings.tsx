/** The home page's list of recordings: the ones still waiting for someone come first. */

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type Participant, type SessionOut } from "../lib/api";
import { formatDateTime } from "../lib/format";
import { CardTitle } from "./CardTitle";
import { Icon, type IconName } from "./Icon";
import { MovementStrip } from "./MovementStrip";
import { PracticeButton } from "./PracticeButton";
import { SessionStatusChip } from "./SessionStatusChip";

const SHOWN = 5;

const STEPS: { icon: IconName; title: string; text: string }[] = [
  { icon: "addPerson", title: "Register", text: "Add a participant by code, never by name." },
  { icon: "dial", title: "Calibrate", text: "Upload a short labelled recording of each movement." },
  { icon: "upload", title: "Upload", text: "Add a session. MyoLens finds the movements in it." },
  { icon: "chart", title: "Review", text: "Check the movements, approve, and read the results." },
];

export function HowItWorks() {
  return (
    <ol className="steps">
      {STEPS.map(({ icon, title, text }) => (
        <li key={title}>
          <span className="tile-icon">
            <Icon name={icon} />
          </span>
          <strong>{title}</strong>
          <span className="muted">{text}</span>
        </li>
      ))}
    </ol>
  );
}

export function RecentRecordings({ participants }: { participants: Participant[] }) {
  const [sessions, setSessions] = useState<SessionOut[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .listMySessions()
      .then((result) => {
        if (!cancelled) setSessions(result);
      })
      // The participants list below still leads to every recording.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (!sessions) return null;

  if (sessions.length === 0) {
    return (
      <section className="card">
        <CardTitle icon="wave">How it works</CardTitle>
        <HowItWorks />
        <div className="card__actions">
          <PracticeButton />
        </div>
      </section>
    );
  }

  const waiting = sessions.filter((s) => s.status !== "approved");
  const shown = [...waiting, ...sessions.filter((s) => s.status === "approved")].slice(0, SHOWN);
  const code = new Map(participants.map((p) => [p.id, p.code]));

  return (
    <section className="card">
      <CardTitle icon="wave">Recordings</CardTitle>
      <p className="muted">
        {waiting.length === 0
          ? "Nothing is waiting for you."
          : `${waiting.length} waiting for you, shown first.`}
      </p>
      <ul aria-label="Recordings" className="people">
        {shown.map((session) => (
          <li key={session.id}>
            <span className="people__text">
              <Link to={`/participants/${session.participant_id}/session/${session.id}`}>
                {code.get(session.participant_id) ?? "Recording"},{" "}
                {formatDateTime(session.created_at)}
              </Link>
              {session.status !== "uploaded" && <MovementStrip sessionId={session.id} />}
            </span>
            <SessionStatusChip status={session.status} />
            <Icon name="chevron" />
          </li>
        ))}
      </ul>
    </section>
  );
}
