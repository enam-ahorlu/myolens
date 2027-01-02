import { afterEach, expect, it, vi } from "vitest";
import { api, type Participant, type SegmentationOut, type SessionMetricsOut } from "./api";
import { collect, movementsCsv, resultsCsv, type ExportRecording } from "./dataExport";
import { recordingCode } from "./recordingCode";

const participant = {
  id: "p1",
  code: "P-01",
  age_band: "30_44",
  sex: "female",
  affected_side: "left",
} as Participant;

const segmentation = {
  session: {
    id: "s1",
    created_at: "2027-01-02T10:00:00Z",
    code: "walk-1",
    calibration_version: 2,
    model_version: "3.1.0",
  },
  bouts: [
    { start_window: 8, start_ms: 1000, end_ms: 2000, task: "UPS", original_task: "WAK", mean_confidence: 0.5, corrected: true, excluded: true, exclusion_reason: "artefact" },
    { start_window: 0, start_ms: 0, end_ms: 1000, task: "WAK", original_task: null, mean_confidence: 0.91, corrected: false, excluded: false, exclusion_reason: null },
  ],
} as unknown as SegmentationOut;

const metrics = {
  reference: "recording",
  channels: ["sEMG: rectus femoris", "sEMG: soleus"],
  tasks: [
    {
      task: "WAK",
      bout_count: 1,
      bout_duration_total_s: 1,
      amp_mean: [12.34567, null],
      amp_peak: [50, null],
      duty_cycle: [80, 0],
      cci_knee: { value: 40.5, windows_used: 6, windows_total: 8 },
      cci_ankle: { value: null, windows_used: 0, windows_total: 8 },
      model_confidence_mean: 0.91,
      correction_rate_pct: 0,
    },
  ],
} as unknown as SessionMetricsOut;

const recording: ExportRecording = { participant, segmentation, metrics };
const table = (text: string) => text.trimEnd().split("\r\n").map((row) => row.split(","));

afterEach(() => vi.restoreAllMocks());

it("writes one row for each movement, with an empty cell where nothing was measured", () => {
  const [header, row, ...rest] = table(resultsCsv([recording]));
  expect(rest).toEqual([]);
  expect(row).toHaveLength(header.length);
  const value = Object.fromEntries(header.map((name, i) => [name, row[i]]));
  expect(value).toMatchObject({
    participant: "P-01",
    recording_code: "walk-1",
    movement: "WAK",
    strength_is_pct_of: "own_peak_in_recording",
    rectus_femoris_mean_pct: "12.346",
    soleus_mean_pct: "",
    co_contraction_knee: "40.5",
    co_contraction_ankle: "",
    windows: "8",
    model_confidence_pct: "91",
    calibration_version: "2",
  });
});

it("writes movement times in order, with what the model said before a correction", () => {
  const [header, first, second] = table(movementsCsv([recording]));
  expect(first).toHaveLength(header.length);
  expect(first.slice(4, 8)).toEqual(["0", "1", "WAK", "WAK"]);
  expect(second.slice(4)).toEqual(["1", "2", "UPS", "WAK", "50", "true", "true", "artefact"]);
});

it("gives no table at all when one recording cannot be read", async () => {
  vi.spyOn(api, "getParticipant").mockResolvedValue(participant);
  vi.spyOn(api, "getSession").mockResolvedValue(segmentation);
  vi.spyOn(api, "getSessionMetrics").mockResolvedValueOnce(metrics).mockRejectedValueOnce(new Error("no"));
  const sessions = ["s1", "s2"].map((id) => ({ id, participant_id: "p1" }));
  await expect(collect(sessions, () => undefined)).rejects.toThrow("no");
  expect(api.getParticipant).toHaveBeenCalledTimes(1);
});

it.each([
  ["walk_01.csv.gz", "walk_01"],
  ["Trial 3 (left).CSV", "Trial-3-left"],
  ["_é.csv", null],
])("turns the file name %s into %s", (name, code) => expect(recordingCode(name)).toBe(code));
