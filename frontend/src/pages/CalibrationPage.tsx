/**
 * Calibration upload and status for one participant (SRS §4.2 C).
 *
 * `RecordingUpload` sends the file. `createCalibration` then has the backend parse it, assess
 * per-task sufficiency (C1/C2), derive the %CAL reference (C3), and run the out-of-distribution
 * guard (C4). A refused (out-of-distribution) calibration is still *retained* per the backend's
 * own error message, so a 422 here still refreshes the active-calibration view rather than being
 * treated as a plain failure with nothing to show.
 */

import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ApiError, api, type CalibrationOut, type ImportFormat } from "../lib/api";
import { CalibrationTiles } from "../components/CalibrationTiles";
import { Icon } from "../components/Icon";
import { Loading } from "../components/Loading";
import { PageHeader } from "../components/PageHeader";
import { ParticipantCrumb } from "../components/ParticipantCrumb";
import { PlacementGuide } from "../components/PlacementGuide";
import { RecordingSteps } from "../components/RecordingSteps";
import { RecordingUpload } from "../components/RecordingUpload";
import { SignalWarnings } from "../components/SignalWarnings";
import { usePageTitle } from "../lib/pageTitle";

export function CalibrationPage() {
  usePageTitle("Calibration");
  const { participantId } = useParams<{ participantId: string }>();
  const [active, setActive] = useState<CalibrationOut | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [neverCalibrated, setNeverCalibrated] = useState(false);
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
          setNeverCalibrated(true);
          setLoadError(null);
          return;
        }
        setLoadError(err instanceof ApiError ? err.message : "Could not load calibration status.");
      });
  }, [participantId]);

  useEffect(() => {
    loadActive();
  }, [loadActive]);

  async function register(objectName: string, format: ImportFormat | null) {
    if (!participantId) return;
    setSubmitNotice(null);
    try {
      const record = await api.createCalibration(participantId, objectName, format);
      setActive(record);
      setSubmitNotice(`Calibration version ${record.version} is saved and in use.`);
    } catch (err) {
      // C4: retained, not discarded. Refresh so the flagged record is visible, and let the upload
      // form say why it cannot be used.
      if (err instanceof ApiError && err.code === "out_of_distribution") loadActive();
      throw err;
    }
  }

  const usable = active && !active.ood_flag;

  return (
    <div className="page">
      <PageHeader
        title="Calibration"
        crumb={participantId && <ParticipantCrumb participantId={participantId} />}
        steps={<RecordingSteps current="Calibrate" />}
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
          <h2 className="card__title">Current calibration</h2>
          <p>
            <strong>Version {active.version}</strong> · {active.difficulty_band} difficulty
            {active.ood_flag && (
              <>
                {" "}
                <span role="status" className="muted">
                  · too unlike the recordings MyoLens learned from, so sessions cannot be labelled
                  with it
                </span>
              </>
            )}
          </p>
          <SignalWarnings warnings={active.signal_warnings} />
          <CalibrationTiles perTask={active.per_task} counts />
          {active.agreement != null && (
            <p>
              <strong>
                MyoLens names {Math.round(active.agreement * 100)}% of this calibration correctly.
              </strong>{" "}
              <span className="muted">
                In a test with 20 people, those with a lower figure tended to get less accurate
                session labels. There is no pass mark. If it looks low, check the electrode
                positions and review the session’s labels with extra care.
              </span>
            </p>
          )}
          {usable && (
            <Link className="button" to={`/participants/${participantId}/session`}>
              Next: upload a session
            </Link>
          )}
        </section>
      ) : (
        neverCalibrated && (
          <div className="card empty">
            <span className="tile-icon tile-icon--large">
              <Icon name="dial" size={24} />
            </span>
            <p>No calibration on record yet.</p>
            <p className="muted">Place the electrodes, record, then upload the file below.</p>
          </div>
        )
      )}

      {!active && !neverCalibrated && !loadError && (
        <section className="card">
          <Loading what="the calibration" />
        </section>
      )}

      {/* Open for a first calibration. Remounted, because an open guide is the reader's to close. */}
      <PlacementGuide key={String(neverCalibrated)} open={neverCalibrated} />

      <section className="card">
        <h2 className="card__title">Upload a calibration</h2>
        <p className="muted">
          A CSV with the nine muscle columns and a column naming the movement in each row. Record every movement several times, with breaks between. A new calibration
          replaces the current one, which stays on record. <Link to="/help">More about the file</Link>
        </p>
        {submitNotice && <p role="status">{submitNotice}</p>}
        {participantId && (
          <RecordingUpload
            kind="calibration"
            participantId={participantId}
            label="Calibration CSV"
            register={register}
          />
        )}
      </section>
    </div>
  );
}
