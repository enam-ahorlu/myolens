import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/api";
import { SessionPage } from "./SessionPage";

const signUpload = vi.fn();
const putToSignedUrl = vi.fn();
const createSession = vi.fn();
const segmentSession = vi.fn();
const correctBout = vi.fn();
const approveSession = vi.fn();
const getSessionMetrics = vi.fn();
const exportSession = vi.fn();
const getSession = vi.fn();
const getSessionEnvelope = vi.fn();
const getParticipant = vi.fn();

vi.mock("../lib/api", async () => {
  const actual = await vi.importActual<typeof import("../lib/api")>("../lib/api");
  return {
    ...actual,
    api: {
      contentTypeFor: (fileName: string) =>
        /\.gz$/i.test(fileName) ? "application/gzip" : "text/csv",
      signUpload: (kind: string, id: string, contentType: string) =>
        signUpload(kind, id, contentType),
      putToSignedUrl: (url: string, contentType: string, file: unknown) =>
        putToSignedUrl(url, contentType, file),
      createSession: (id: string, objectName: string) => createSession(id, objectName),
      segmentSession: (sessionId: string, performed: string[], useChecked: boolean) =>
        segmentSession(sessionId, performed, useChecked),
      correctBout: (sessionId: string, boutId: string, body: unknown) =>
        correctBout(sessionId, boutId, body),
      approveSession: (sessionId: string, allChecked: boolean) =>
        approveSession(sessionId, allChecked),
      getSessionMetrics: (sessionId: string) => getSessionMetrics(sessionId),
      exportSession: (sessionId: string) => exportSession(sessionId),
      getSession: (sessionId: string) => getSession(sessionId),
      getSessionEnvelope: (sessionId: string) => getSessionEnvelope(sessionId),
      getParticipant: (id: string) => getParticipant(id),
    },
  };
});

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/participants/p1/session"]}>
      <Routes>
        <Route path="/participants/:participantId/session" element={<SessionPage />} />
        <Route path="/participants/:participantId/session/:sessionId" element={<SessionPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

function upload(file: File) {
  fireEvent.change(screen.getByLabelText(/session recording csv/i), {
    target: { files: [file] },
  });
  fireEvent.click(screen.getByRole("button", { name: /^upload$/i }));
}

const TWO_BOUTS = {
  session: {
    id: "s1",
    participant_id: "p1",
    status: "segmented",
    sample_count: 100000,
    duration_seconds: 52.1,
    model_version: "ensemble-1.0.0",
    calibration_version: 2,
    window_count: 40,
  },
  bouts: [
    {
      id: "b1",
      task: "WAK",
      start_window: 0,
      end_window: 8,
      start_ms: 0,
      end_ms: 2000,
      window_count: 8,
      mean_confidence: 0.91,
      flagged: false,
      flag_reasons: [],
      excluded: false,
      exclusion_reason: null,
      corrected: false,
      original_task: null,
    },
    {
      id: "b2",
      task: "DNS",
      start_window: 8,
      end_window: 13,
      start_ms: 2000,
      end_ms: 3200,
      window_count: 5,
      mean_confidence: 0.4,
      flagged: true,
      flag_reasons: ["low_confidence"],
      excluded: false,
      exclusion_reason: null,
      corrected: false,
      original_task: null,
    },
  ],
  flagged_count: 1,
  calibrated_tasks: ["DNS", "STDUP", "UPS", "WAK"],
};

async function getToReview() {
  signUpload.mockResolvedValue({
    object_name: "session/p1/abc.csv",
    upload_url: "https://storage.example/signed",
    method: "PUT",
    expires_in_seconds: 900,
  });
  putToSignedUrl.mockResolvedValue(undefined);
  createSession.mockResolvedValue({
    id: "s1",
    participant_id: "p1",
    status: "uploaded",
    sample_count: 100000,
    duration_seconds: 52.1,
    model_version: null,
    calibration_version: null,
    window_count: null,
  });
  segmentSession.mockResolvedValue(TWO_BOUTS);

  renderPage();
  upload(new File(["Time\n"], "recording.csv", { type: "text/csv" }));
  await screen.findByText(/session s1/i);
  fireEvent.click(screen.getByRole("button", { name: /run segmentation/i }));
  await screen.findByText(/2 bouts/i);
}

beforeEach(() => {
  getParticipant.mockReset();
  getParticipant.mockResolvedValue({ id: "p1", code: "P-014" });
  getSessionEnvelope.mockReset();
  getSessionEnvelope.mockResolvedValue({
    session_id: "s1",
    bin_ms: 100,
    channels: { "sEMG: soleus": [0, 50, 100, 20], "sEMG: rectus femoris": null },
  });
});

describe("SessionPage", () => {
  beforeEach(() => {
    signUpload.mockReset();
    putToSignedUrl.mockReset();
    createSession.mockReset();
    segmentSession.mockReset();
    correctBout.mockReset();
    approveSession.mockReset();
    getSessionMetrics.mockReset();
    // Default to an empty, resolved metrics response -- most tests don't care about Results and
    // would otherwise leave the ResultsSection's effect calling an unmocked function.
    getSessionMetrics.mockResolvedValue({
      session_id: "s1",
      channels: [],
      flagged_count: 0,
      tasks: [],
    });
    exportSession.mockReset();
  });

  it("uploads a recording through sign -> PUT -> register, then offers segmentation", async () => {
    signUpload.mockResolvedValue({
      object_name: "session/p1/abc.csv",
      upload_url: "https://storage.example/signed",
      method: "PUT",
      expires_in_seconds: 900,
    });
    putToSignedUrl.mockResolvedValue(undefined);
    createSession.mockResolvedValue({
      id: "s1",
      participant_id: "p1",
      status: "uploaded",
      sample_count: 100000,
      duration_seconds: 52.1,
      model_version: null,
      calibration_version: null,
      window_count: null,
    });

    renderPage();
    const file = new File(["Time\n"], "recording.csv", { type: "text/csv" });
    upload(file);

    await waitFor(() => expect(createSession).toHaveBeenCalledWith("p1", "session/p1/abc.csv"));
    expect(await screen.findByText(/session s1/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /run segmentation/i })).toBeInTheDocument();
  });

  it("runs segmentation and shows the resulting bouts", async () => {
    signUpload.mockResolvedValue({
      object_name: "session/p1/abc.csv",
      upload_url: "https://storage.example/signed",
      method: "PUT",
      expires_in_seconds: 900,
    });
    putToSignedUrl.mockResolvedValue(undefined);
    createSession.mockResolvedValue({
      id: "s1",
      participant_id: "p1",
      status: "uploaded",
      sample_count: 100000,
      duration_seconds: 52.1,
      model_version: null,
      calibration_version: null,
      window_count: null,
    });
    segmentSession.mockResolvedValue({
      session: {
        id: "s1",
        participant_id: "p1",
        status: "segmented",
        sample_count: 100000,
        duration_seconds: 52.1,
        model_version: "ensemble-1.0.0",
        calibration_version: 2,
        window_count: 40,
      },
      bouts: [
        {
          id: "b1",
          task: "WAK",
          start_window: 0,
          end_window: 8,
          start_ms: 0,
          end_ms: 2000,
          window_count: 8,
          mean_confidence: 0.91,
          flagged: false,
          flag_reasons: [],
          excluded: false,
          exclusion_reason: null,
          corrected: false,
          original_task: null,
        },
        {
          id: "b2",
          task: "DNS",
          start_window: 8,
          end_window: 13,
          start_ms: 2000,
          end_ms: 3200,
          window_count: 5,
          mean_confidence: 0.4,
          flagged: true,
          flag_reasons: ["low_confidence"],
          excluded: false,
          exclusion_reason: null,
          corrected: false,
          original_task: null,
        },
      ],
      flagged_count: 1,
      calibrated_tasks: ["DNS", "STDUP", "UPS", "WAK"],
    });

    renderPage();
    upload(new File(["Time\n"], "recording.csv", { type: "text/csv" }));
    await screen.findByText(/session s1/i);

    fireEvent.click(screen.getByRole("button", { name: /run segmentation/i }));

    await waitFor(() => expect(segmentSession).toHaveBeenCalledWith("s1", ["DNS", "STDUP", "UPS", "WAK"], true),
    );
    expect(await screen.findByText(/2 bouts/i)).toBeInTheDocument();
    expect(screen.getByText(/1 flagged for review/i)).toBeInTheDocument();
  });

  it("sends only the movements left ticked, and needs at least one", async () => {
    signUpload.mockResolvedValue({ object_name: "o", upload_url: "https://storage.example/s" });
    putToSignedUrl.mockResolvedValue(undefined);
    createSession.mockResolvedValue({ ...TWO_BOUTS.session, status: "uploaded", window_count: null });
    segmentSession.mockResolvedValue(TWO_BOUTS);
    renderPage();
    upload(new File(["Time\n"], "recording.csv", { type: "text/csv" }));

    fireEvent.click(await screen.findByLabelText("Sit to stand"));
    fireEvent.click(screen.getByLabelText("Stair ascent"));
    fireEvent.click(screen.getByLabelText("Stair descent"));
    fireEvent.click(screen.getByLabelText("Level walking"));
    expect(screen.getByRole("button", { name: /run segmentation/i })).toBeDisabled();

    fireEvent.click(screen.getByLabelText("Level walking"));
    fireEvent.click(screen.getByLabelText("Stair descent"));
    fireEvent.click(screen.getByRole("button", { name: /run segmentation/i }));
    await waitFor(() => expect(segmentSession).toHaveBeenCalledWith("s1", ["DNS", "WAK"], true));
  });

  it("surfaces a not-calibrated refusal from segmentation", async () => {
    signUpload.mockResolvedValue({
      object_name: "session/p1/abc.csv",
      upload_url: "https://storage.example/signed",
      method: "PUT",
      expires_in_seconds: 900,
    });
    putToSignedUrl.mockResolvedValue(undefined);
    createSession.mockResolvedValue({
      id: "s1",
      participant_id: "p1",
      status: "uploaded",
      sample_count: 100000,
      duration_seconds: 52.1,
      model_version: null,
      calibration_version: null,
      window_count: null,
    });
    segmentSession.mockRejectedValue(
      new ApiError(412, "not_calibrated", "This participant has no completed calibration.", []),
    );

    renderPage();
    upload(new File(["Time\n"], "recording.csv", { type: "text/csv" }));
    await screen.findByText(/session s1/i);

    fireEvent.click(screen.getByRole("button", { name: /run segmentation/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/no completed calibration/i);
  });

  it("surfaces an upload failure without creating a session", async () => {
    signUpload.mockRejectedValue(
      new ApiError(401, "unauthenticated", "No signed-in user.", []),
    );

    renderPage();
    upload(new File(["Time\n"], "recording.csv", { type: "text/csv" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/no signed-in user/i);
    expect(createSession).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /run segmentation/i })).not.toBeInTheDocument();
  });

  it("sorts bouts least-certain first (E2) and labels the ordering", async () => {
    await getToReview();

    // b2 (0.40 confidence) starts later than b1 (0.91 confidence) but must render first.
    const rows = screen.getAllByRole("row").filter((r) => r.getAttribute("aria-label"));
    expect(rows[0]).toHaveAttribute("aria-label", "Bout b2");
    expect(rows[1]).toHaveAttribute("aria-label", "Bout b1");
    expect(screen.getByRole("note")).toHaveTextContent(/sorted least-certain first/i);
  });

  it("renders the segmentation timeline once bouts exist (E1)", async () => {
    await getToReview();
    expect(screen.getByRole("list", { name: /segmentation timeline/i })).toBeInTheDocument();
  });

  it("relabels a bout and reflects the correction", async () => {
    await getToReview();

    correctBout.mockResolvedValue({
      bouts: [{ ...TWO_BOUTS.bouts[1], task: "UPS", corrected: true, original_task: "DNS" }],
      removed_bout_ids: [],
    });

    const row = screen.getByLabelText("Action for bout b2").closest("tr") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: /apply/i }));

    await waitFor(() =>
      expect(correctBout).toHaveBeenCalledWith("s1", "b2", { op: "relabel", task: "STDUP" }),
    );
    expect(await screen.findByText(/\(corrected\)/i)).toBeInTheDocument();
  });

  it("offers only the corrections the backend would accept", async () => {
    await getToReview();
    const row = screen.getByLabelText("Bout b2");
    const relabel = within(row).getByLabelText(/relabel task/i);
    expect(within(relabel).queryByText("Stair descent")).not.toBeInTheDocument();

    const action = within(row).getByLabelText(/action for bout/i);
    fireEvent.change(action, { target: { value: "merge" } });
    // The other bout touches this one but is a different task.
    expect(within(row).getByLabelText(/merge with neighbour/i)).toBeDisabled();
    expect(within(row).getByRole("button", { name: /apply/i })).toBeDisabled();
  });

  it("splits at a time in seconds, sent as a window index", async () => {
    await getToReview();
    correctBout.mockResolvedValue({ bouts: [], removed_bout_ids: [] });
    const row = screen.getByLabelText("Bout b1");
    fireEvent.change(within(row).getByLabelText(/action for bout/i), {
      target: { value: "split" },
    });
    fireEvent.change(within(row).getByLabelText(/split time/i), { target: { value: "0.5" } });
    fireEvent.click(within(row).getByRole("button", { name: /apply/i }));
    await waitFor(() =>
      expect(correctBout).toHaveBeenCalledWith("s1", "b1", { op: "split", at_window: 4 }),
    );
  });

  it("does not call an unreviewed bout verified, and puts flags into words", async () => {
    await getToReview();
    expect(screen.queryByText(/verified/i)).not.toBeInTheDocument();
    expect(within(screen.getByLabelText("Bout b1")).getByText("No flag")).toBeInTheDocument();
    expect(screen.getByText("Low confidence")).toBeInTheDocument();
  });

  it("shows the muscle signals and highlights the bout being looked at", async () => {
    await getToReview();
    expect(await screen.findByRole("img", { name: /soleus: highest activity 100%/i })).toBeInTheDocument();
    expect(screen.getByText(/no usable calibration signal/i)).toBeInTheDocument();
    expect(document.querySelector(".traces__active")).toBeNull();
    fireEvent.mouseEnter(screen.getByLabelText("Bout b2"));
    expect(document.querySelector(".traces__active")).not.toBeNull();
  });

  it("names the participant, so a reviewer can see whose recording this is", async () => {
    await getToReview();
    expect(await screen.findByRole("link", { name: /participant P-014/i })).toBeInTheDocument();
  });

  it("gives a new recording its own address, without fetching what it already has", async () => {
    getSession.mockReset();
    await getToReview();
    // The upload form belongs to the bare address only, so its absence shows the page moved.
    expect(screen.queryByLabelText(/session recording csv/i)).not.toBeInTheDocument();
    expect(getSession).not.toHaveBeenCalled();
  });

  it("finds a bout from the timeline, and offers the clicked time as the split point", async () => {
    await getToReview();
    fireEvent.click(document.querySelector(".timeline-bout__hit") as HTMLElement);
    const row = screen.getByLabelText("Bout b1");
    expect(row).toHaveClass("bout-row--active");
    expect(screen.getByLabelText("Action for bout b1")).toHaveFocus();

    fireEvent.change(within(row).getByLabelText(/action for bout/i), { target: { value: "split" } });
    const plot = await screen.findByRole("img", { name: /soleus/i });
    vi.spyOn(plot, "getBoundingClientRect").mockReturnValue({ left: 0, width: 3200 } as DOMRect);
    fireEvent.click(plot, { clientX: 640 });
    // 0.64 s is nearest to the window that starts at 0.625 s.
    expect(within(row).getByLabelText(/split time/i)).toHaveValue(0.625);
  });

  it("can list the bouts as recorded", async () => {
    await getToReview();
    fireEvent.change(screen.getByLabelText("Order"), { target: { value: "time" } });
    const rows = screen.getAllByRole("row").filter((r) => r.getAttribute("aria-label"));
    expect(rows.map((r) => r.getAttribute("aria-label"))).toEqual(["Bout b1", "Bout b2"]);
  });

  it("excludes a bout and removes its review controls", async () => {
    await getToReview();

    correctBout.mockResolvedValue({
      bouts: [{ ...TWO_BOUTS.bouts[1], excluded: true, exclusion_reason: "artefact" }],
      removed_bout_ids: [],
    });

    const row = screen.getByLabelText("Action for bout b2").closest("tr") as HTMLElement;
    fireEvent.change(within(row).getByRole("combobox", { name: /action for bout/i }), {
      target: { value: "exclude" },
    });
    fireEvent.click(within(row).getByRole("button", { name: /apply/i }));

    await waitFor(() =>
      expect(correctBout).toHaveBeenCalledWith("s1", "b2", {
        op: "exclude",
        reason: "artefact",
      }),
    );
    expect(await screen.findByText("artefact")).toBeInTheDocument();
  });

  it("surfaces a rejected relabel (uncalibrated task) without losing the bout", async () => {
    await getToReview();

    correctBout.mockRejectedValue(
      new ApiError(
        422,
        "validation_failed",
        "'STDUP' is not a task this participant is calibrated for",
        [],
      ),
    );

    const row = screen.getByLabelText("Action for bout b1").closest("tr") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: /apply/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/not a task this participant/i);
    expect(screen.getByText(/2 bouts/i)).toBeInTheDocument();
  });

  it("approves the segmentation and locks further corrections", async () => {
    await getToReview();

    approveSession.mockResolvedValue({ ...TWO_BOUTS.session, status: "approved" });

    fireEvent.click(screen.getByRole("button", { name: /approve segmentation/i }));

    await waitFor(() => expect(approveSession).toHaveBeenCalledWith("s1", false));
    expect(await screen.findByText(/approved segmentation/i)).toBeInTheDocument();
    expect(screen.queryByLabelText("Action for bout b1")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /approve segmentation/i }),
    ).not.toBeInTheDocument();
  });

  it("passes on the reviewer's statement that every bout was checked", async () => {
    await getToReview();
    approveSession.mockResolvedValue({ ...TWO_BOUTS.session, status: "approved" });
    fireEvent.click(screen.getByRole("checkbox", { name: /i checked every bout/i }));
    fireEvent.click(screen.getByRole("button", { name: /approve segmentation/i }));
    await waitFor(() => expect(approveSession).toHaveBeenCalledWith("s1", true));
  });

  it("says when earlier recordings helped, and can run again without them", async () => {
    getSession.mockResolvedValue({
      ...TWO_BOUTS,
      session: { ...TWO_BOUTS.session, learned_from: 5, performed_tasks: ["DNS", "WAK"] },
    });
    segmentSession.mockResolvedValue({
      ...TWO_BOUTS,
      session: { ...TWO_BOUTS.session, learned_from: 0 },
    });
    render(
      <MemoryRouter initialEntries={["/participants/p1/session/s1"]}>
        <Routes>
          <Route path="/participants/:participantId/session/:sessionId" element={<SessionPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText(/help of 5 earlier recordings/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /run again without them/i }));
    await waitFor(() => expect(segmentSession).toHaveBeenCalledWith("s1", ["DNS", "WAK"], false));
    await waitFor(() => expect(screen.queryByText(/help of 5/i)).not.toBeInTheDocument());
  });

  it("loads and shows the §3.3 metrics once approved", async () => {
    await getToReview();
    approveSession.mockResolvedValue({ ...TWO_BOUTS.session, status: "approved" });
    getSessionMetrics.mockResolvedValue({
      session_id: "s1",
      channels: ["ch1", "ch2", "ch3", "ch4", "ch5", "ch6", "ch7", "ch8", "ch9"],
      flagged_count: 1,
      tasks: [
        {
          task: "WAK",
          bout_count: 1,
          bout_duration_total_s: 2.0,
          amp_mean: [10, 12, null, 8, 9, 11, 7, 6, 5],
          amp_peak: [20, 22, null, 18, 19, 21, 17, 16, 15],
          duty_cycle: [30, 32, 0, 28, 29, 31, 27, 26, 25],
          cci_knee: { value: 0.42, windows_used: 6, windows_total: 8 },
          cci_ankle: { value: null, windows_used: 0, windows_total: 8 },
          model_confidence_mean: 0.91,
          correction_rate_pct: 0,
        },
      ],
    });

    fireEvent.click(screen.getByRole("button", { name: /approve segmentation/i }));
    await waitFor(() => expect(approveSession).toHaveBeenCalled());

    expect(await screen.findByText(/0.42 \(6\/8 windows\)/)).toBeInTheDocument();
    expect(screen.getByText(/— \(0\/8 windows\)/)).toBeInTheDocument();

    // Found on the deployed app: an unabbreviated TaskBadge renders the label itself, and the
    // label was printed again beside it -- "Level walking Level walking".
    const summary = screen.getByRole("table", { name: /summary by movement/i });
    expect(within(summary).getByRole("rowheader").textContent).toBe("WAK Level walking");
    // A muscle with no usable calibration stays a dash, and the measure can be switched.
    const muscle = () => screen.getByRole("row", { name: /^ch3/ });
    expect(muscle()).toHaveTextContent("ch3—");
    fireEvent.click(screen.getByRole("button", { name: /duty cycle/i }));
    expect(screen.getByRole("row", { name: /^ch1/ })).toHaveTextContent("ch130.0");
  });

  it("downloads the PDF export via a blob URL", async () => {
    await getToReview();
    approveSession.mockResolvedValue({ ...TWO_BOUTS.session, status: "approved" });
    getSessionMetrics.mockResolvedValue({
      session_id: "s1",
      channels: [],
      flagged_count: 0,
      tasks: [],
    });
    const blob = new Blob(["%PDF-fake"], { type: "application/pdf" });
    exportSession.mockResolvedValue(blob);

    const createObjectURL = vi.fn().mockReturnValue("blob:fake");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });

    fireEvent.click(screen.getByRole("button", { name: /approve segmentation/i }));
    await waitFor(() => expect(approveSession).toHaveBeenCalled());
    await screen.findByText(/no task had any non-excluded bout/i);

    fireEvent.click(screen.getByRole("button", { name: /download pdf report/i }));

    await waitFor(() => expect(exportSession).toHaveBeenCalledWith("s1"));
    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:fake");
    vi.unstubAllGlobals();
  });
});

describe("SessionPage file picker", () => {
  it("offers gzipped recordings, which is all the demo data is", async () => {
    renderPage();
    const input = await screen.findByLabelText(/session recording csv/i);
    expect(input.getAttribute("accept")).toContain(".gz");
  });
});

describe("SessionPage review ordering on the page", () => {
  const segmented = {
    session: {
      id: "s1",
      participant_id: "p1",
      status: "segmented",
      sample_count: 40320,
      duration_seconds: 21,
      model_version: "ensemble-1.0.0",
      calibration_version: 1,
      window_count: 167,
    },
    bouts: [
      {
        id: "b1",
        task: "WAK",
        start_window: 0,
        end_window: 8,
        start_ms: 0,
        end_ms: 1000,
        window_count: 8,
        mean_confidence: 0.9,
        flagged: false,
        flag_reasons: [],
        excluded: false,
        exclusion_reason: null,
        corrected: false,
        original_task: null,
      },
    ],
    flagged_count: 0,
    calibrated_tasks: ["DNS", "STDUP", "UPS", "WAK"],
  };

  async function reachSegmented() {
    signUpload.mockResolvedValue({ upload_url: "https://bucket/put", object_name: "session/o1" });
    putToSignedUrl.mockResolvedValue(undefined);
    createSession.mockResolvedValue({ ...segmented.session, status: "uploaded", window_count: null });
    segmentSession.mockResolvedValue(segmented);
    renderPage();
    const input = await screen.findByLabelText(/session recording csv/i);
    fireEvent.change(input, {
      target: { files: [new File(["x"], "demo_Sub10_session.csv.gz", { type: "" })] },
    });
    fireEvent.click(screen.getByRole("button", { name: /^upload$/i }));
    fireEvent.click(await screen.findByRole("button", { name: /run segmentation/i }));
    return await screen.findByRole("button", { name: /approve segmentation/i });
  }

  // Found by walking the deployed app: the approve control sat in the session card, above the
  // review table, so the operator met "Approve segmentation" before scrolling to a single bout.
  // The product's whole claim is that a human reviews before any metric exists, so the reading
  // order should say so. This asserts the DOM order, which is what a screen reader and a
  // scrolling eye both follow.
  it("puts the approve control after the bouts it is approving", async () => {
    const approve = await reachSegmented();
    const table = screen.getByRole("table");
    expect(table.compareDocumentPosition(approve) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("SessionPage reopened by id", () => {
  // The route that closed the walkthrough's one raised gap. Before it existed, a segmentation and
  // every correction made to it lived only in the tab that produced them.
  const REOPENED = {
    session: {
      id: "s1",
      participant_id: "p1",
      status: "segmented" as const,
      created_at: "2026-08-15T18:26:00Z",
      sample_count: 40320,
      duration_seconds: 21,
      model_version: "ensemble-1.0.0",
      calibration_version: 1,
      window_count: 167,
    },
    bouts: [
      {
        id: "b1",
        task: "WAK",
        start_window: 0,
        end_window: 16,
        start_ms: 0,
        end_ms: 2000,
        window_count: 16,
        mean_confidence: 0.55,
        flagged: true,
        flag_reasons: ["low_confidence"],
        excluded: false,
        exclusion_reason: null,
        corrected: true,
        original_task: "DNS",
      },
    ],
    flagged_count: 1,
    calibrated_tasks: ["DNS", "STDUP", "UPS", "WAK"],
  };

  function renderReopened() {
    return render(
      <MemoryRouter initialEntries={["/participants/p1/session/s1"]}>
        <Routes>
          <Route
            path="/participants/:participantId/session/:sessionId"
            element={<SessionPage />}
          />
        </Routes>
      </MemoryRouter>,
    );
  }

  beforeEach(() => {
    getSession.mockReset();
    getSessionMetrics.mockReset();
    getSessionMetrics.mockResolvedValue({
      session_id: "s1",
      channels: [],
      flagged_count: 0,
      tasks: [],
    });
  });

  it("hydrates the session and its bouts, correction and all", async () => {
    getSession.mockResolvedValue(REOPENED);
    renderReopened();

    expect(await screen.findByText(/1 bout · 1 flagged for review/i)).toBeInTheDocument();
    expect(screen.getByText(/\(corrected\)/i)).toBeInTheDocument();
    expect(getSession).toHaveBeenCalledWith("s1");
  });

  it("sorts least-certain first and leaves out the upload form", async () => {
    getSession.mockResolvedValue({
      ...REOPENED,
      bouts: [{ ...REOPENED.bouts[0], id: "sure", mean_confidence: 0.95, flag_reasons: [] }, ...REOPENED.bouts],
    });
    renderReopened();
    await screen.findByText(/2 bouts/i);
    const rows = screen.getAllByRole("row").filter((r) => r.getAttribute("aria-label"));
    expect(rows[0]).toHaveAttribute("aria-label", "Bout b1");
    expect(screen.queryByRole("button", { name: /^upload$/i })).not.toBeInTheDocument();
  });

  it("surfaces a refusal rather than rendering an empty screen", async () => {
    getSession.mockRejectedValue(new ApiError(404, "not_found", "No such session.", []));
    renderReopened();

    expect(await screen.findByText(/no such session/i)).toBeInTheDocument();
  });
});
