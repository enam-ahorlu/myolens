/**
 * Results as tables for a statistics program.
 *
 * Built here from the same figures the results page shows, so the two can never disagree. Only
 * approved recordings are written: before approval nobody has signed off on the labels.
 */

import { api, type Participant, type SegmentationOut, type SessionMetricsOut } from "./api";

export type ExportTable = "results" | "movements";

export interface ExportRecording {
  participant: Participant;
  segmentation: SegmentationOut;
  metrics: SessionMetricsOut;
}

type Cell = string | number | boolean | null;

function csv(rows: Cell[][]): string {
  const cell = (value: Cell) => {
    const text = value === null ? "" : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return rows.map((row) => `${row.map(cell).join(",")}\r\n`).join("");
}

const rounded = (value: number | null, decimals: number) =>
  value === null ? null : Number(value.toFixed(decimals));

const IDENTITY = ["participant", "recording_code", "recording_id", "uploaded_at"];
const identity = ({ participant, segmentation: { session } }: ExportRecording): Cell[] => [
  participant.code,
  session.code,
  session.id,
  session.created_at,
];

const muscleName = (channel: string) => channel.replace(/^sEMG: /, "").replace(/ /g, "_");

/** One row for each movement in each recording. */
export function resultsCsv(recordings: ExportRecording[]): string {
  const channels = recordings[0]?.metrics.channels ?? [];
  const header = [
    ...IDENTITY,
    "age_band",
    "sex",
    "affected_side",
    "movement",
    "bouts",
    "seconds",
    ...channels.flatMap((c) =>
      ["mean_pct", "peak_pct", "active_pct"].map((m) => `${muscleName(c)}_${m}`),
    ),
    "co_contraction_knee",
    "co_contraction_knee_windows",
    "co_contraction_ankle",
    "co_contraction_ankle_windows",
    "windows",
    "model_confidence_pct",
    "corrected_pct",
    "strength_is_pct_of",
    "calibration_version",
    "model_version",
  ];
  const rows = recordings.flatMap((recording) => {
    const { participant, metrics, segmentation } = recording;
    return metrics.tasks.map((task): Cell[] => [
      ...identity(recording),
      participant.age_band,
      participant.sex,
      participant.affected_side,
      task.task,
      task.bout_count,
      rounded(task.bout_duration_total_s, 3),
      ...channels.flatMap((_, i) => [
        rounded(task.amp_mean[i], 3),
        rounded(task.amp_peak[i], 3),
        rounded(task.duty_cycle[i], 3),
      ]),
      rounded(task.cci_knee.value, 3),
      task.cci_knee.windows_used,
      rounded(task.cci_ankle.value, 3),
      task.cci_ankle.windows_used,
      task.cci_knee.windows_total,
      rounded(task.model_confidence_mean * 100, 2),
      rounded(task.correction_rate_pct, 2),
      metrics.reference === "recording" ? "own_peak_in_recording" : "calibration_peak",
      segmentation.session.calibration_version,
      segmentation.session.model_version,
    ]);
  });
  return csv([header, ...rows]);
}

/** One row for each movement in time, with what the model said and what the reviewer decided. */
export function movementsCsv(recordings: ExportRecording[]): string {
  const header = [
    ...IDENTITY,
    "start_s",
    "end_s",
    "movement",
    "model_movement",
    "model_confidence_pct",
    "corrected",
    "excluded",
    "exclusion_reason",
  ];
  const rows = recordings.flatMap((recording) =>
    [...recording.segmentation.bouts]
      .sort((a, b) => a.start_window - b.start_window)
      .map((bout): Cell[] => [
        ...identity(recording),
        bout.start_ms / 1000,
        bout.end_ms / 1000,
        bout.task,
        bout.original_task ?? bout.task,
        rounded(bout.mean_confidence * 100, 2),
        bout.corrected,
        bout.excluded,
        bout.exclusion_reason,
      ]),
  );
  return csv([header, ...rows]);
}

/**
 * Everything both tables need, one recording at a time. It fails as a whole: a table that quietly
 * left a recording out would be worse than none.
 */
export async function collect(
  sessions: { id: string; participant_id: string }[],
  onProgress: (done: number) => void,
): Promise<ExportRecording[]> {
  const participants = new Map<string, Participant>();
  const recordings: ExportRecording[] = [];
  for (const { id, participant_id } of sessions) {
    const participant = participants.get(participant_id) ?? (await api.getParticipant(participant_id));
    participants.set(participant_id, participant);
    const [segmentation, metrics] = await Promise.all([api.getSession(id), api.getSessionMetrics(id)]);
    recordings.push({ participant, segmentation, metrics });
    onProgress(recordings.length);
  }
  return recordings;
}

export function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
