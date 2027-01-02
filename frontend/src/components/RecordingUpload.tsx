/**
 * Choosing, checking and sending a recording. Both upload pages use it.
 *
 * Three calls, not one: `signUpload` mints a signed URL (ADR-002), `putToSignedUrl` sends the file
 * straight to the bucket, and `register` has the backend read what landed there.
 */

import { useEffect, useRef, useState } from "react";
import { ApiError, api, type ImportFormat, type UploadKind } from "../lib/api";
import { checkRecording, layoutToDescribe } from "../lib/checkRecording";
import {
  describe,
  keepAnswers,
  startingAnswers,
  type Answers,
  type Layout,
} from "../lib/importLayout";
import { PRACTICE_CODE, exampleFile } from "../lib/practice";
import { FilePicker } from "./FilePicker";
import { ImportForm } from "./ImportForm";

type Phase = "idle" | "signing" | "uploading" | "registering";

export function RecordingUpload({
  kind,
  participantId,
  label,
  register,
}: {
  kind: UploadKind;
  participantId: string;
  label: string;
  /** Hands the uploaded file to the backend. An error it throws is shown here. */
  register: (objectName: string, format: ImportFormat | null) => Promise<void>;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  // Set while the file is an export whose columns have to be described.
  const [asked, setAsked] = useState<{ layout: Layout; answers: Answers; kept: boolean } | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [sent, setSent] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [practising, setPractising] = useState(false);
  // The answer for a file that has since been replaced is dropped.
  const latest = useRef<File | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getParticipant(participantId)
      .then((p) => {
        if (!cancelled) setPractising(p.code === PRACTICE_CODE);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [participantId]);

  async function choose(next: File | null) {
    latest.current = next;
    setFile(next);
    setProblems([]);
    setAsked(null);
    setError(null);
    if (next) await inspect(next);
  }

  /** Whether the file can be sent as it is. If not, says why or asks about its columns. */
  async function inspect(next: File): Promise<boolean> {
    const found = await checkRecording(next, kind);
    const layout = found.length > 0 ? await layoutToDescribe(next) : null;
    if (latest.current !== next) return false;
    if (layout) setAsked({ layout, ...startingAnswers(layout, kind) });
    else setProblems(found);
    return found.length === 0;
  }

  async function chooseExample() {
    try {
      await choose(await exampleFile(kind));
    } catch {
      setError("Could not load the example recording. Please try again.");
    }
  }

  const described = asked && describe(asked.layout, kind, asked.answers);
  const format = described && "format" in described ? described.format : null;

  async function handleUpload(event: React.FormEvent) {
    event.preventDefault();
    if (!file || (asked && !format)) return;
    setError(null);
    setSent(0);
    try {
      setPhase("signing");
      // Pressed before the check was back.
      if (!asked && !(await inspect(file))) return;
      const contentType = api.contentTypeFor(file.name);
      const signed = await api.signUpload(kind, participantId, contentType);

      setPhase("uploading");
      await api.putToSignedUrl(signed.upload_url, contentType, file, setSent);

      setPhase("registering");
      await register(signed.object_name, format);
      if (asked) keepAnswers(asked.layout, kind, asked.answers);
      void choose(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The upload failed. Please try again.");
    } finally {
      setPhase("idle");
    }
  }

  const busy = phase !== "idle";
  const percent = Math.round(sent * 100);

  return (
    <form onSubmit={(event) => void handleUpload(event)}>
      <FilePicker
        id={`${kind}-file`}
        label={label}
        file={file}
        onChoose={(next) => void choose(next)}
        disabled={busy}
      />
      {problems.length > 0 && (
        <div role="alert">
          <strong>This file cannot be used yet.</strong>
          {problems.map((problem) => (
            <p key={problem}>{problem}</p>
          ))}
        </div>
      )}
      {asked && (
        <ImportForm
          layout={asked.layout}
          kind={kind}
          answers={asked.answers}
          kept={asked.kept}
          onChange={(answers) => setAsked({ ...asked, answers })}
          disabled={busy}
        />
      )}
      {error && <p role="alert">{error}</p>}
      {busy && (
        <div className="working">
          <progress
            aria-label="Upload"
            {...(phase === "uploading" ? { value: percent, max: 100 } : {})}
          />
          <p role="status">
            {phase === "signing" && "Getting ready…"}
            {phase === "uploading" && "Sending the file…"}
            {phase === "registering" && "Sent. Checking the whole recording…"}
            {phase === "uploading" && <span aria-hidden="true"> {percent}%</span>}
          </p>
        </div>
      )}
      <div className="row">
        <button type="submit" disabled={!file || busy || problems.length > 0 || (asked !== null && !format)}>
          {busy ? "Uploading…" : "Upload"}
        </button>
        {practising && !file && (
          <button
            type="button"
            className="button button--quiet"
            onClick={() => void chooseExample()}
          >
            Use the example recording
          </button>
        )}
      </div>
    </form>
  );
}
