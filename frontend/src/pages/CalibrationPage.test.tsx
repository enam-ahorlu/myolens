import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/api";
import { CalibrationPage } from "./CalibrationPage";

const getActiveCalibration = vi.fn();
const signUpload = vi.fn();
const getParticipant = vi.fn();
const putToSignedUrl = vi.fn();
const createCalibration = vi.fn();

const checkRecording = vi.fn();
vi.mock("../lib/checkRecording", () => ({
  checkRecording: (file: File, kind: string) => checkRecording(file, kind),
  layoutToDescribe: () => Promise.resolve(null),
}));

vi.mock("../lib/api", async () => {
  const actual = await vi.importActual<typeof import("../lib/api")>("../lib/api");
  return {
    ...actual,
    api: {
      getActiveCalibration: (id: string) => getActiveCalibration(id),
      getParticipant: () => getParticipant(),
      contentTypeFor: (fileName: string) =>
        /\.gz$/i.test(fileName) ? "application/gzip" : "text/csv",
      signUpload: (kind: string, id: string, contentType: string) =>
        signUpload(kind, id, contentType),
      putToSignedUrl: (url: string, contentType: string, file: unknown) =>
        putToSignedUrl(url, contentType, file),
      createCalibration: (id: string, objectName: string) => createCalibration(id, objectName),
    },
  };
});

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/participants/p1/calibration"]}>
      <Routes>
        <Route path="/participants/:participantId/calibration" element={<CalibrationPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  checkRecording.mockReset().mockResolvedValue([]);
  getParticipant.mockReset().mockResolvedValue({ id: "p1", code: "P-014" });
});

describe("CalibrationPage", () => {
  beforeEach(() => {
    getActiveCalibration.mockReset();
    signUpload.mockReset();
    putToSignedUrl.mockReset();
    createCalibration.mockReset();
  });

  it("shows a no-calibration message for a brand-new participant (412 not_calibrated)", async () => {
    getActiveCalibration.mockRejectedValue(
      new ApiError(412, "not_calibrated", "This participant has no completed calibration.", []),
    );
    renderPage();
    expect(await screen.findByText(/no calibration on record yet/i)).toBeInTheDocument();
  });

  it("shows the active calibration's per-task sufficiency", async () => {
    getActiveCalibration.mockResolvedValue({
      id: "c1",
      participant_id: "p1",
      version: 2,
      created_at: "2026-08-15T00:00:00Z",
      per_task: {
        DNS: { window_count: 12, block_count: 3, status: "calibrated", sufficient: true },
        STDUP: { window_count: 0, block_count: 0, status: "insufficient", sufficient: false },
        UPS: { window_count: 10, block_count: 3, status: "calibrated", sufficient: true },
        WAK: { window_count: 15, block_count: 4, status: "calibrated", sufficient: true },
      },
      envelope_peak: [1, 1, 1, 1, 1, 1, 1, 1, 1],
      mahalanobis: 6.2,
      difficulty_band: "typical",
      ood_flag: false,
      active: true,
      signal_warnings: [
        { fault: "hum", channel: "sEMG: rectus femoris" },
        { fault: "units", channel: null },
      ],
      agreement: null,
    });

    renderPage();

    expect(await screen.findByText(/version 2/i)).toBeInTheDocument();
    expect(screen.getByText("sEMG: rectus femoris").closest("li")).toHaveTextContent(/mains hum/);
    expect(screen.getByText(/do not look like millivolts/)).toBeInTheDocument();
    expect(screen.getByText(/typical difficulty/)).toBeInTheDocument();
    expect(screen.getByText("Insufficient")).toBeInTheDocument();
    expect(screen.getAllByText("Calibrated")).toHaveLength(3);
    expect(screen.queryByText(/of this calibration correctly/)).not.toBeInTheDocument();
  });

  it("says how much of the calibration the models name correctly, without a pass mark", async () => {
    getActiveCalibration.mockResolvedValue({
      id: "c1",
      participant_id: "p1",
      version: 1,
      created_at: "2026-12-31T00:00:00Z",
      per_task: {},
      envelope_peak: [1, 1, 1, 1, 1, 1, 1, 1, 1],
      mahalanobis: 6.2,
      difficulty_band: "typical",
      ood_flag: false,
      active: true,
      signal_warnings: [],
      agreement: 0.816,
    });

    renderPage();

    expect(await screen.findByText(/names 82% of this calibration correctly/)).toBeInTheDocument();
    expect(screen.getByText(/no pass mark/)).toBeInTheDocument();
  });

  it("flags an out-of-distribution active calibration rather than hiding it", async () => {
    getActiveCalibration.mockResolvedValue({
      id: "c1",
      participant_id: "p1",
      version: 1,
      created_at: "2026-08-15T00:00:00Z",
      per_task: {},
      envelope_peak: [0, 0, 0, 0, 0, 0, 0, 0, 0],
      mahalanobis: 20,
      difficulty_band: "hard",
      ood_flag: true,
      active: true,
    });

    renderPage();

    expect(await screen.findByText(/too unlike the recordings/i)).toBeInTheDocument();
  });

  it("uploads a file through sign, PUT, then register, and shows the result", async () => {
    getActiveCalibration.mockRejectedValue(
      new ApiError(412, "not_calibrated", "This participant has no completed calibration.", []),
    );
    signUpload.mockResolvedValue({
      object_name: "calibration/p1/abc.csv",
      upload_url: "https://storage.example/signed",
      method: "PUT",
      expires_in_seconds: 900,
    });
    putToSignedUrl.mockResolvedValue(undefined);
    createCalibration.mockResolvedValue({
      id: "c2",
      participant_id: "p1",
      version: 1,
      created_at: "2026-08-15T00:00:00Z",
      per_task: {},
      envelope_peak: [0, 0, 0, 0, 0, 0, 0, 0, 0],
      mahalanobis: 5,
      difficulty_band: "typical",
      ood_flag: false,
      active: true,
    });

    renderPage();
    await screen.findByText(/no calibration on record yet/i);

    const file = new File(["Time,label\n"], "capture.csv", { type: "text/csv" });
    fireEvent.change(screen.getByLabelText(/calibration csv/i), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: /upload/i }));

    await waitFor(() => expect(createCalibration).toHaveBeenCalledWith("p1", "calibration/p1/abc.csv"));
    expect(await screen.findByText(/calibration version 1 is saved/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /next: upload a session/i })).toBeInTheDocument();
  });

  it("surfaces an out-of-distribution refusal without discarding the retained record", async () => {
    getActiveCalibration.mockRejectedValueOnce(
      new ApiError(412, "not_calibrated", "This participant has no completed calibration.", []),
    );
    signUpload.mockResolvedValue({
      object_name: "calibration/p1/abc.csv",
      upload_url: "https://storage.example/signed",
      method: "PUT",
      expires_in_seconds: 900,
    });
    putToSignedUrl.mockResolvedValue(undefined);
    createCalibration.mockRejectedValue(
      new ApiError(
        422,
        "out_of_distribution",
        "This participant's calibration lies outside the distribution the model was trained on.",
        [],
      ),
    );
    getActiveCalibration.mockResolvedValueOnce({
      id: "c3",
      participant_id: "p1",
      version: 1,
      created_at: "2026-08-15T00:00:00Z",
      per_task: {},
      envelope_peak: [0, 0, 0, 0, 0, 0, 0, 0, 0],
      mahalanobis: 20,
      difficulty_band: "hard",
      ood_flag: true,
      active: true,
    });

    renderPage();
    await screen.findByText(/no calibration on record yet/i);

    const file = new File(["Time,label\n"], "capture.csv", { type: "text/csv" });
    fireEvent.change(screen.getByLabelText(/calibration csv/i), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: /upload/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/outside the distribution/i);
    expect(await screen.findByText(/too unlike the recordings/i)).toBeInTheDocument();
  });
});

describe("CalibrationPage file picker", () => {
  it("offers the example recording to the practice participant only", async () => {
    getActiveCalibration.mockRejectedValue(new ApiError(412, "not_calibrated", "None.", []));
    const { unmount } = renderPage();
    await screen.findByText(/participant p-014/i);
    expect(screen.queryByRole("button", { name: /example recording/i })).not.toBeInTheDocument();
    unmount();

    getParticipant.mockResolvedValue({ id: "p1", code: "PRACTICE" });
    renderPage();
    expect(await screen.findByRole("button", { name: /example recording/i })).toBeInTheDocument();
  });

  it("opens the placement guide for a first calibration", async () => {
    getActiveCalibration.mockRejectedValue(new ApiError(412, "not_calibrated", "None.", []));
    renderPage();
    await screen.findByText(/no calibration on record yet/i);
    expect(screen.getByText(/where to place the nine/i).closest("details")).toHaveAttribute("open");
  });

  it("offers gzipped captures, which is all the demo data is", async () => {
    getActiveCalibration.mockRejectedValue(
      new ApiError(412, "not_calibrated", "This participant has no completed calibration.", []),
    );
    renderPage();
    const input = await screen.findByLabelText(/calibration csv/i);
    expect(input.getAttribute("accept")).toContain(".gz");
  });
});
