/**
 * The typed HTTP client for the backend (§10's frozen API surface).
 *
 * Every call attaches the signed-in clinician's Firebase ID token as a bearer credential
 * (ADR-004) and parses the backend's one error shape (`app.errors.ErrorEnvelope`) into a typed
 * `ApiError` on failure, so a component can switch on `error.code` the same way the SRS's error
 * table does, rather than re-parsing a response body at every call site.
 */

import { getFirebaseAuth } from "./firebase";
import { whileSaving } from "./newVersion";

const BASE_URL = import.meta.env.VITE_API_BASE_URL;

/**
 * What the two upload file pickers offer.
 *
 * Both halves of the decision have to agree: `contentTypeFor` below already returns
 * `application/gzip` for a `.gz` name, the signed URL is minted for that type, and the API reads
 * plain or gzipped CSV (D1). The `accept` attribute did not, so the native picker greyed out
 * every recording the product actually ships -- the demo captures in `backend/artifacts/demo/`
 * are all `.csv.gz`. Exported from one place so the two screens cannot drift apart again.
 *
 * `accept` is a filter, not a guarantee: a caller can still choose "all files". The montage and
 * content-type checks on the server are what refuse a bad upload, and they are unchanged.
 */
export const UPLOAD_ACCEPT = ".csv,.gz,.csv.gz,text/csv,application/gzip";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Array<Record<string, unknown>>;

  constructor(status: number, code: string, message: string, details: Array<Record<string, unknown>>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface ErrorEnvelope {
  code: string;
  message: string;
  details?: Array<Record<string, unknown>>;
}

async function authHeader(): Promise<Record<string, string>> {
  const user = getFirebaseAuth().currentUser;
  if (!user) {
    // Every route requires authentication (I2); a call made with no signed-in user is a bug in
    // the caller, not something the backend should have to explain with a 401 round trip.
    throw new ApiError(401, "unauthenticated", "No signed-in user.", []);
  }
  const token = await user.getIdToken();
  return { Authorization: `Bearer ${token}` };
}

type RequestOptions = RequestInit & { auth?: boolean };

function request<T>(path: string, init: RequestOptions = {}): Promise<T> {
  return init.method ? whileSaving(() => send<T>(path, init)) : send<T>(path, init);
}

async function send<T>(path: string, init: RequestOptions): Promise<T> {
  const { auth = true, headers, ...rest } = init;
  const authHeaders = auth ? await authHeader() : {};

  const response = await fetch(`${BASE_URL}${path}`, {
    ...rest,
    headers: {
      ...(rest.body ? { "Content-Type": "application/json" } : {}),
      ...authHeaders,
      ...headers,
    },
  });

  if (!response.ok) {
    let envelope: ErrorEnvelope | null = null;
    try {
      envelope = (await response.json()) as ErrorEnvelope;
    } catch {
      // A non-JSON error body (a proxy timeout page, for instance) still needs to surface as
      // *something* rather than an unhandled JSON-parse exception.
    }
    throw new ApiError(
      response.status,
      envelope?.code ?? "unknown",
      envelope?.message ?? `Request failed with status ${response.status}.`,
      envelope?.details ?? [],
    );
  }

  if (response.status === 204 || response.headers.get("content-length") === "0") {
    return undefined as T;
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    // The PDF export (G1) is the one route that returns a binary body -- callers that expect
    // that use `requestBlob` below instead of this generic JSON path.
    return undefined as T;
  }
  return (await response.json()) as T;
}

async function requestBlob(path: string): Promise<Blob> {
  const authHeaders = await authHeader();
  const response = await fetch(`${BASE_URL}${path}`, { headers: authHeaders });
  if (!response.ok) {
    let envelope: ErrorEnvelope | null = null;
    try {
      envelope = (await response.json()) as ErrorEnvelope;
    } catch {
      // see request()
    }
    throw new ApiError(
      response.status,
      envelope?.code ?? "unknown",
      envelope?.message ?? `Request failed with status ${response.status}.`,
      envelope?.details ?? [],
    );
  }
  return response.blob();
}

// ---- Participants (B1/B2, A3) ----------------------------------------------------------------

export type AgeBand = "under_18" | "18_29" | "30_44" | "45_59" | "60_74" | "75_plus";
export type Sex = "female" | "male" | "other" | "undisclosed";
export type AffectedSide = "left" | "right" | "bilateral" | "none";

export interface Participant {
  id: string;
  code: string;
  age_band: AgeBand;
  sex: Sex;
  affected_side: AffectedSide;
  notes: string;
  created_by: string;
  difficulty_band: string | null;
}

export interface ParticipantInput {
  code: string;
  age_band: AgeBand;
  sex: Sex;
  affected_side: AffectedSide;
  notes?: string;
}

// ---- Uploads, calibration -----------------------------------------------------------------

export type UploadKind = "calibration" | "session";

/** How an export is laid out, when it is not in MyoLens's own format (ADR-013). */
export interface ImportFormat {
  skip_lines: number;
  delimiter: "," | ";" | "\t";
  decimal: "." | ",";
  unit: "V" | "mV" | "uV";
  muscles: { index: number; name: string }[];
  time: { index: number; name: string } | null;
  time_unit: "s" | "ms";
  rate_hz: number | null;
  label: { index: number; name: string } | null;
}

export interface SignUploadResponse {
  object_name: string;
  upload_url: string;
  method: string;
  expires_in_seconds: number;
}

/** A fault found in an uploaded signal. `channel` is `null` when it concerns the whole recording. */
export interface SignalWarningOut {
  fault: string;
  channel: string | null;
}

export interface TaskCalibrationOut {
  window_count: number;
  block_count: number;
  status: string;
  sufficient: boolean;
}

export interface CalibrationOut {
  id: string;
  participant_id: string;
  version: number;
  created_at: string;
  per_task: Record<string, TaskCalibrationOut>;
  envelope_peak: number[];
  mahalanobis: number;
  difficulty_band: string;
  ood_flag: boolean;
  active: boolean;
  signal_warnings: SignalWarningOut[];
  /** Share of the calibration the models name correctly, 0 to 1. `null` when it was not measured. */
  agreement: number | null;
}

// ---- Sessions, segmentation (D1-D8) --------------------------------------------------------

export type SessionStatus = "uploaded" | "segmented" | "approved";

export interface SessionOut {
  id: string;
  participant_id: string;
  status: SessionStatus;
  created_at: string;
  sample_count: number;
  duration_seconds: number;
  model_version: string | null;
  /** `null` once labelled means there was no calibration: each muscle is measured against its own
   * peak in the recording. */
  calibration_version: number | null;
  /** Only without a calibration: does the signal resemble what the models learned from? */
  signal_check: "familiar" | "unfamiliar" | "not_checked" | null;
  window_count: number | null;
  /** Movements the labels were limited to. `null` before segmentation and on older sessions. */
  performed_tasks: string[] | null;
  signal_warnings: SignalWarningOut[];
  /** How many earlier checked recordings of this participant helped label this one. */
  learned_from: number;
  /** The file was an export in another layout, which MyoLens converted. */
  converted: boolean;
  /** What the clinician calls this recording, if they chose to keep its file name. */
  code: string | null;
}

export interface BoutOut {
  id: string;
  task: string;
  /** Half-open window range: `end_window` is the first window of the next bout. */
  start_window: number;
  end_window: number;
  start_ms: number;
  end_ms: number;
  window_count: number;
  mean_confidence: number;
  flagged: boolean;
  flag_reasons: string[];
  excluded: boolean;
  exclusion_reason: string | null;
  corrected: boolean;
  original_task: string | null;
  /** The movement that came second. `null` on recordings segmented before it was kept. */
  runner_up: string | null;
  /** A reviewer marked this bout as checked, or decided its movement by relabelling it. */
  checked: boolean;
}

/** The correction that undo would take back next. */
export interface UndoOut {
  op: string;
  start_ms: number;
}

export interface SegmentationOut {
  session: SessionOut;
  bouts: BoutOut[];
  flagged_count: number;
  calibrated_tasks: string[];
  undo: UndoOut | null;
}

/** Peak muscle activity per time bin, as a percentage of calibration, or of the recording's own peak
 * where there was none. A channel is `null` when it has no usable peak. */
export interface EnvelopeOut {
  session_id: string;
  bin_ms: number;
  channels: Record<string, number[] | null>;
}

// ---- Segmentation review (E3-E8) -----------------------------------------------------------

export type ExclusionReason = "artefact" | "transition" | "unobserved";

export type BoutCorrection =
  | { op: "relabel"; task: string }
  | { op: "split"; at_window: number }
  | { op: "merge"; neighbor_bout_id: string }
  | { op: "exclude"; reason: ExclusionReason }
  | { op: "restore" }
  | { op: "check" }
  | { op: "uncheck" };

export interface BoutCorrectionOut {
  bouts: BoutOut[];
  removed_bout_ids: string[];
  undo: UndoOut | null;
}

// ---- Results: metrics (F1), export (G1) ----------------------------------------------------

export interface CoContractionOut {
  value: number | null;
  windows_used: number;
  windows_total: number;
  /** The figure cannot be trusted without a calibration, so it is not given. */
  withheld: boolean;
}

export interface TaskMetricsOut {
  task: string;
  bout_count: number;
  bout_duration_total_s: number;
  //: 9 values, %CAL, in montage channel order -- null where the calibration channel it would be
  // divided by produced no usable signal.
  amp_mean: Array<number | null>;
  amp_peak: Array<number | null>;
  duty_cycle: Array<number | null>;
  cci_knee: CoContractionOut;
  cci_ankle: CoContractionOut;
  model_confidence_mean: number;
  correction_rate_pct: number;
}

export interface SessionMetricsOut {
  session_id: string;
  channels: string[];
  flagged_count: number;
  /** What the strengths are a percentage of: the calibration's peak or the recording's own. */
  reference: "calibration" | "recording";
  tasks: TaskMetricsOut[];
}

// ---- Model card (H1) --------------------------------------------------------------------

export type PredictorMode = "ensemble" | "svm_only";

export interface AccuracyRegime {
  predictor: PredictorMode;
  label: string;
  macro_f1: number;
  balanced_acc: number;
  n_windows: number;
}

/** A leave-one-subject-out figure with the normalisation regime that produced it (FR-09). */
export interface LosoRegime {
  regime: string;
  label: string;
  macro_f1: number;
  n_subjects: number;
  describes_this_system: boolean;
}

export interface HeldOutValidation {
  holdout_subjects: number[];
  training_subjects_n: number;
  n_windows: number;
  seed: number;
}

export interface TrainingProtocol {
  created_utc: string;
  window_ms: number;
  step_ms: number;
  bandpass_hz: number[];
  bandpass_order: number;
  envelope_ms: number;
  normalisation_mode: string;
}

export interface ModelCard {
  active_predictor: PredictorMode;
  active_version: string;
  active_sha256: string;
  loso_accuracy: LosoRegime[];
  accuracy_regimes: AccuracyRegime[];
  held_out_validation: HeldOutValidation;
  training_protocol: TrainingProtocol;
  classes: string[];
  montage_channels: string[];
  montage_contract_version: string;
  failure_modes: string[];
  intended_use: string;
}

// ---- Administration (A4) ---------------------------------------------------------------------

export type Role = "clinician" | "admin";

export interface Clinician {
  uid: string;
  email: string | null;
  role: Role;
  disabled: boolean;
}

export const api = {
  // Unauthenticated (see backend/app/routers/models.py) -- reachable from the footer before
  // sign-in, the same as the route itself.
  getModelCard: () => request<ModelCard>("/v1/models/current", { auth: false }),

  listParticipants: () => request<Participant[]>("/v1/participants"),

  getParticipant: (id: string) => request<Participant>(`/v1/participants/${id}`),

  createParticipant: (body: ParticipantInput) =>
    request<Participant>("/v1/participants", { method: "POST", body: JSON.stringify(body) }),

  editParticipant: (id: string, body: Partial<ParticipantInput>) =>
    request<Participant>(`/v1/participants/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  deleteParticipant: (id: string) =>
    request<void>(`/v1/participants/${id}`, { method: "DELETE" }),

  // ---- Uploads (ADR-002) ------------------------------------------------------------------

  // The browser's `File.type` is not trustworthy for this decision. Windows with Excel
  // installed reports a plain .csv as "application/vnd.ms-excel", and some browsers report an
  // empty string for .csv.gz -- both of which the API's content-type allow-list rejects. The
  // file extension is what we actually know, so it is what decides.
  contentTypeFor: (fileName: string): string =>
    /\.gz$/i.test(fileName) ? "application/gzip" : "text/csv",

  signUpload: (kind: UploadKind, participantId: string, contentType = "text/csv") =>
    request<SignUploadResponse>("/v1/uploads/sign", {
      method: "POST",
      body: JSON.stringify({ kind, participant_id: participantId, content_type: contentType }),
    }),

  // The signed URL is a direct-to-bucket PUT, not a backend route -- it carries no auth header
  // of ours (the signature itself is the credential) and the bucket's response body is not
  // JSON, so this bypasses `request()` entirely rather than forcing it through a shape it
  // wasn't built for.
  //
  // XMLHttpRequest and not fetch, because fetch cannot say how much has been sent.
  putToSignedUrl: (
    uploadUrl: string,
    contentType: string,
    file: File | Blob,
    onProgress?: (share: number) => void,
  ) =>
    whileSaving(() => new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const fail = (message: string) => reject(new ApiError(xhr.status, "upload_failed", message, []));
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) onProgress?.(event.loaded / event.total);
      };
      xhr.onload = () =>
        xhr.status >= 200 && xhr.status < 300
          ? resolve()
          : fail(`The upload to storage failed (status ${xhr.status}).`);
      xhr.onerror = () => fail("The upload was interrupted. Check your connection and try again.");
      xhr.open("PUT", uploadUrl);
      xhr.setRequestHeader("Content-Type", contentType);
      xhr.send(file);
    })),

  // ---- Calibration (C1-C5) ------------------------------------------------------------------

  createCalibration: (participantId: string, objectName: string, format: ImportFormat | null = null) =>
    request<CalibrationOut>("/v1/calibrations", {
      method: "POST",
      body: JSON.stringify({
        participant_id: participantId,
        object_name: objectName,
        import_format: format,
      }),
    }),

  getActiveCalibration: (participantId: string) =>
    request<CalibrationOut>(`/v1/participants/${participantId}/calibration/active`),

  // ---- Sessions, segmentation (D1-D8) -------------------------------------------------------

  createSession: (
    participantId: string,
    objectName: string,
    format: ImportFormat | null = null,
    code: string | null = null,
  ) =>
    request<SessionOut>("/v1/sessions", {
      method: "POST",
      body: JSON.stringify({
        participant_id: participantId,
        object_name: objectName,
        import_format: format,
        code,
      }),
    }),

  segmentSession: (sessionId: string, performedTasks: string[], useChecked: boolean) =>
    request<SegmentationOut>(`/v1/sessions/${sessionId}/segment`, {
      method: "POST",
      body: JSON.stringify({ performed_tasks: performedTasks, use_checked: useChecked }),
    }),

  // Retrieval. `getSession` returns the same shape `segmentSession` does, so reopening a session
  // and having just segmented one are the same state as far as this client is concerned.
  listParticipantSessions: (participantId: string) =>
    request<SessionOut[]>(`/v1/participants/${participantId}/sessions`),

  /** Every recording this account uploaded, newest first. */
  listMySessions: () => request<SessionOut[]>("/v1/sessions"),

  getSession: (sessionId: string) => request<SegmentationOut>(`/v1/sessions/${sessionId}`),

  getSessionEnvelope: (sessionId: string) =>
    request<EnvelopeOut>(`/v1/sessions/${sessionId}/envelope`),

  // ---- Segmentation review, approval (E3-E8) ------------------------------------------------

  correctBout: (sessionId: string, boutId: string, correction: BoutCorrection) =>
    request<BoutCorrectionOut>(`/v1/sessions/${sessionId}/bouts/${boutId}`, {
      method: "PATCH",
      body: JSON.stringify(correction),
    }),

  undoCorrection: (sessionId: string) =>
    request<BoutCorrectionOut>(`/v1/sessions/${sessionId}/undo`, { method: "POST" }),

  approveSession: (sessionId: string, allChecked: boolean) =>
    request<SessionOut>(`/v1/sessions/${sessionId}/approve`, {
      method: "POST",
      body: JSON.stringify({ all_checked: allChecked }),
    }),

  // ---- Results: metrics (F1), export (G1) ---------------------------------------------------

  getSessionMetrics: (sessionId: string) =>
    request<SessionMetricsOut>(`/v1/sessions/${sessionId}/metrics`),

  exportSession: (sessionId: string) => requestBlob(`/v1/sessions/${sessionId}/export`),

  // ---- Administration (A4) -------------------------------------------------------------------

  listClinicians: () => request<Clinician[]>("/v1/admin/clinicians"),

  setClinicianRole: (uid: string, role: Role) =>
    request<Clinician>(`/v1/admin/clinicians/${uid}/role`, {
      method: "PATCH",
      body: JSON.stringify({ role }),
    }),

  // request/requestBlob exported directly in case a future screen needs a frozen-surface route
  // not yet wrapped above.
  request,
  requestBlob,
};
