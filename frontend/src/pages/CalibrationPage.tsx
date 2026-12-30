/**
 * Calibration upload and status for one participant (SRS §4.2 C).
 *
 * The upload flow is three calls, not one: `signUpload` mints a V4 signed URL (ADR-002),
 * `putToSignedUrl` PUTs the CSV straight to the bucket (never through our own backend), and
 * `createCalibration` registers the now-landed object so the backend can parse it, assess
 * per-task sufficiency (C1/C2), derive the %CAL reference (C3), and run the out-of-distribution
 * guard (C4). A refused (out-of-distribution) calibration is still *retained* per the backend's
 * own error message, so a 422 here still refreshes the active-calibration view rather than being
 * treated as a plain failure with nothing to show.
 */

import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { ApiError, api, type CalibrationOut } from "../lib/api";
import { CalibrationTiles } from "../components/CalibrationTiles";
import { CardTitle } from "../components/CardTitle";
import { FilePicker } from "../components/FilePicker";
import { Icon } from "../components/Icon";
import { PageHeader } from "../components/PageHeader";
import { ParticipantCrumb } from "../components/ParticipantCrumb";
import { PlacementGuide } from "../components/PlacementGuide";
import { SignalWarnings } from "../components/SignalWarnings";
import { usePageTitle } from "../lib/pageTitle";

type Phase = "idle" | "signing" | "uploading" | "registering";

export function CalibrationPage() {
  usePageTitle("Calibration");
  const { participantId } = useParams<{ participantId: string }>();
  const [active, setActive] = useState<CalibrationOut | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitNotice, setSubmitNotice] = useState<string | null>(null);

  const loadActive = useCallback(() => {
    if (!participantId) return;
    api
      .getActiveCalibration(participantId)
      .then((record) => {
        setActive(record);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        // No calibration yet is expected for a brand-new participant, not a failure to report.
        if (err instanceof ApiError && err.code === "not_calibrated") {
          setActive(null);
          setLoadError(null);
          return;
        }
        setLoadError(err instanceof ApiError ? err.message : "Could not load calibration status.");
      });
  }, [participantId]);

  useEffect(() => {
    loadActive();
  }, [loadActive]);

  async function handleUpload(event: React.FormEvent) {
    event.preventDefault();
    if (!participantId || !file) return;
    setSubmitError(null);
    setSubmitNotice(null);

    try {
      setPhase("signing");
      const contentType = api.contentTypeFor(file.name);
      const signed = await api.signUpload("calibration", participantId, contentType);

      setPhase("uploading");
      await api.putToSignedUrl(signed.upload_url, contentType, file);

      setPhase("registering");
      const record = await api.createCalibration(participantId, signed.object_name);
      setActive(record);
      setSubmitNotice(`Calibration v${record.version} registered.`);
      setFile(null);
    } catch (err) {
      if (err instanceof ApiError && err.code === "out_of_distribution") {
        // C4: retained, not discarded -- refresh so the flagged record is visible, but still
        // tell the clinician plainly why segmentation can't proceed on it.
        setSubmitError(err.message);
        loadActive();
      } else {
        setSubmitError(
          err instanceof ApiError ? err.message : "Calibration upload failed. Please try again.",
        );
      }
    } finally {
      setPhase("idle");
    }
  }

  const busy = phase !== "idle";

  return (
    <div className="page">
      <PageHeader
        title="Calibration"
        icon="dial"
        crumb={participantId && <ParticipantCrumb participantId={participantId} />}
      >
        <p className="page-header__sub">
          A short labelled recording that shows MyoLens how this person moves.
        </p>
      </PageHeader>

      {loadError && (
        <p role="alert">
          {loadError}
        </p>
      )}

      {active ? (
        <section className="card">
          <CardTitle icon="wave">Current calibration</CardTitle>
          <p>
            <strong>Version {active.version}</strong> · {active.difficulty_band} difficulty
            {active.ood_flag && (
              <>
                {" "}
                <span role="status" className="muted">
                  · flagged out-of-distribution; segmentation is refused on this version
                </span>
              </>
            )}
          </p>
          <SignalWarnings warnings={active.signal_warnings} />
          <CalibrationTiles perTask={active.per_task} counts />
        </section>
      ) : (
        !loadError && (
          <div className="card empty">
            <span className="tile-icon tile-icon--large">
              <Icon name="dial" size={24} />
            </span>
            <p>No calibration on record yet.</p>
            <p className="muted">Place the electrodes, record, then upload the file below.</p>
          </div>
        )
      )}

      <PlacementGuide />

      <section className="card">
        <CardTitle icon="upload">Upload a new calibration capture</CardTitle>
        <p className="muted">
          A labelled CSV: the nine montage channels plus a <code>label</code> column, with several
          non-contiguous blocks per task. Uploading a new capture supersedes the current one. The
          previous version is kept, not deleted.
        </p>
        <form onSubmit={(event) => void handleUpload(event)}>
          <FilePicker
            id="calibration-file"
            label="Calibration CSV"
            file={file}
            onChoose={setFile}
            disabled={busy}
          />
          {submitError && (
            <p role="alert">
              {submitError}
            </p>
          )}
          {submitNotice && <p role="status">{submitNotice}</p>}
          <button type="submit" disabled={!file || busy}>
            {phase === "idle" && "Upload"}
            {phase === "signing" && "Requesting upload URL…"}
            {phase === "uploading" && "Uploading…"}
            {phase === "registering" && "Registering…"}
          </button>
        </form>
      </section>
    </div>
  );
}
