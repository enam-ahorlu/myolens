/**
 * Several recordings of one participant: each is sent, checked and labelled in turn, and left for
 * review. One bad file never stops the others.
 */

import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ApiError, api } from "../lib/api";
import { checkRecording, layoutToDescribe } from "../lib/checkRecording";
import {
  describe,
  keepAnswers,
  layoutKey,
  startingAnswers,
  type Answers,
  type Layout,
} from "../lib/importLayout";
import { recordingCode } from "../lib/recordingCode";
import { TASKS, type Task } from "../lib/tasks";
import { ImportForm } from "./ImportForm";
import { MovementChoice } from "./MovementChoice";

type State = "checking" | "ready" | "refused" | "working" | "done" | "failed";

interface Item {
  file: File;
  state: State;
  text: string;
  layout: Layout | null;
  sessionId: string | null;
}

const KIND = "session";

export function BatchUpload({
  files,
  participantId,
  keepNames,
  onBusy,
}: {
  files: File[];
  participantId: string;
  keepNames: boolean;
  onBusy: (busy: boolean) => void;
}) {
  const [items, setItems] = useState<Item[]>(() =>
    files.map((file) => ({ file, state: "checking", text: "Checking…", layout: null, sessionId: null })),
  );
  // One description for all files with the same columns.
  const [asked, setAsked] = useState<Record<string, { layout: Layout; answers: Answers; kept: boolean }>>({});
  const [performed, setPerformed] = useState<Task[]>([...TASKS]);
  const [useChecked, setUseChecked] = useState(true);
  const [busy, setBusy] = useState(false);
  const [stopped, setStopped] = useState<string | null>(null);

  const update = (index: number, change: Partial<Item>) =>
    setItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...change } : item)));

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      for (const [index, file] of files.entries()) {
        const problems = await checkRecording(file, KIND);
        const layout = problems.length > 0 ? await layoutToDescribe(file) : null;
        if (cancelled) return;
        if (layout) {
          const key = layoutKey(layout, KIND);
          setAsked((prev) =>
            key in prev ? prev : { ...prev, [key]: { layout, ...startingAnswers(layout, KIND) } },
          );
        }
        const refused = problems.length > 0 && !layout;
        update(index, {
          layout,
          state: refused ? "refused" : "ready",
          text: refused ? problems.join(" ") : "",
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [files]);

  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  /** The file's own description, since two files with the same columns can differ in rate. */
  const described = useMemo(
    () =>
      items.map(({ layout }) =>
        layout ? describe(layout, KIND, asked[layoutKey(layout, KIND)].answers) : null,
      ),
    [items, asked],
  );
  const open = Object.values(asked).some(
    ({ layout, answers }) => "missing" in describe(layout, KIND, answers),
  );
  const waiting = items.filter((item) => item.state === "ready" || item.state === "failed").length;
  const checking = items.some((item) => item.state === "checking");

  async function start() {
    setBusy(true);
    onBusy(true);
    setStopped(null);
    for (const [index, item] of items.entries()) {
      if (item.state !== "ready" && item.state !== "failed") continue;
      const description = described[index];
      if (description && "missing" in description) {
        update(index, { state: "failed", text: description.missing });
        continue;
      }
      let { sessionId } = item;
      try {
        if (!sessionId) {
          update(index, { state: "working", text: "Sending…" });
          const type = api.contentTypeFor(item.file.name);
          const signed = await api.signUpload(KIND, participantId, type);
          await api.putToSignedUrl(signed.upload_url, type, item.file, (share) =>
            update(index, { text: `Sending… ${Math.round(share * 100)}%` }),
          );
          update(index, { text: "Checking the whole recording…" });
          const created = await api.createSession(
            participantId,
            signed.object_name,
            description?.format ?? null,
            keepNames ? recordingCode(item.file.name) : null,
          );
          sessionId = created.id;
        }
        update(index, { state: "working", sessionId, text: "Finding the movements…" });
        const { flagged_count } = await api.segmentSession(sessionId, performed, useChecked);
        update(index, {
          state: "done",
          text: flagged_count === 0 ? "None of its bouts are flagged." : `Flagged for a closer look: ${flagged_count}.`,
        });
      } catch (err) {
        const text = err instanceof ApiError ? err.message : "This did not work.";
        update(index, { state: "failed", sessionId, text });
        if (err instanceof ApiError && err.code === "rate_limited") {
          setStopped("The hourly limit is reached. The files that are left can be sent later from here.");
          break;
        }
      }
    }
    for (const { layout, answers } of Object.values(asked)) keepAnswers(layout, KIND, answers);
    setBusy(false);
    onBusy(false);
  }

  const failed = items.some((item) => item.state === "failed");

  return (
    <>
      {Object.entries(asked).map(([key, { layout, answers, kept }], i) => (
        <ImportForm
          key={key}
          id={`import-${i}`}
          layout={layout}
          kind={KIND}
          answers={answers}
          kept={kept}
          onChange={(next) => setAsked((prev) => ({ ...prev, [key]: { ...prev[key], answers: next } }))}
          disabled={busy}
          files={items.filter((it) => it.layout && layoutKey(it.layout, KIND) === key).length}
        />
      ))}
      <MovementChoice
        many
        performed={performed}
        onPerformed={setPerformed}
        useChecked={useChecked}
        onUseChecked={setUseChecked}
        disabled={busy}
      />
      <ul aria-label="Files" className="people">
        {items.map(({ file, state, text, sessionId }, index) => (
          <li key={index}>
            <span className="people__text">
              {sessionId && state !== "working" ? (
                <Link to={`/participants/${participantId}/session/${sessionId}`}>{file.name}</Link>
              ) : (
                <strong>{file.name}</strong>
              )}
              <span className="muted">
                {state === "refused" && "Cannot be used. "}
                {state === "failed" && "Not finished. "}
                {state === "done" && "Ready to review. "}
                {state === "ready" ? "Ready to send" : text}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {stopped && <p role="alert">{stopped}</p>}
      {(waiting > 0 || busy) && (
        <button
          type="button"
          className="button"
          onClick={() => void start()}
          disabled={busy || checking || open || performed.length === 0}
        >
          {busy
            ? "Working…"
            : failed
              ? `Try ${waiting === 1 ? "1 file" : `${waiting} files`} again`
              : `Upload and label ${waiting === 1 ? "1 file" : `${waiting} files`}`}
        </button>
      )}
      <p role="status" className={busy ? "muted" : "visually-hidden"}>
        {busy
          ? `${items.filter((i) => i.state === "done").length} of ${items.filter((i) => i.state !== "refused").length} ready. Keep this page open.`
          : checking
            ? "Checking the files"
            : ""}
      </p>
    </>
  );
}
