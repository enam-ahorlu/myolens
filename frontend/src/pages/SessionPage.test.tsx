import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/api";
import { SessionPage } from "./SessionPage";

const signUpload = vi.fn();
const putToSignedUrl = vi.fn();
const createSession = vi.fn();
const segmentSession = vi.fn();
const correctBout = vi.fn();
const undoCorrection = vi.fn();
const approveSession = vi.fn();
const getSessionMetrics = vi.fn();
const exportSession = vi.fn();
const getSession = vi.fn();
const getSessionEnvelope = vi.fn();
const getParticipant = vi.fn();
const getActiveCalibration = vi.fn();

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
      contentTypeFor: (fileName: string) =>
        /\.gz$/i.test(fileName) ? "application/gzip" : "text/csv",
      signUpload: (kind: string, id: string, contentType: string) =>
        signUpload(kind, id, contentType),
      putToSignedUrl: (...args: unknown[]) => putToSignedUrl(...args),
      createSession: (id: string, objectName: string) => createSession(id, objectName),
      segmentSession: (sessionId: string, performed: string[], useChecked: boolean) =>
        segmentSession(sessionId, performed, useChecked),
      correctBout: (sessionId: string, boutId: string, body: unknown) =>
        correctBout(sessionId, boutId, body),
      undoCorrection: (sessionId: string) => undoCorrection(sessionId),
      approveSession: (sessionId: string, allChecked: boolean) =>
        approveSession(sessionId, allChecked),
      getSessionMetrics: (sessionId: string) => getSessionMetrics(sessionId),
      exportSession: (sessionId: string) => exportSession(sessionId),
      getSession: (sessionId: string) => getSession(sessionId),
      getSessionEnvelope: (sessionId: string) => getSessionEnvelope(sessionId),
      getParticipant: (id: string) => getParticipant(id),
      getActiveCalibration: (id: string) => getActiveCalibration(id),
    },
  };
});

beforeEach(() => {
  checkRecording.mockReset().mockResolvedValue([]);
  getActiveCalibration.mockReset().mockResolvedValue({ ood_flag: false });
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

const rows = () => [...document.querySelectorAll<HTMLElement>("tr[data-bout]")];
const row = (id: string) => rows().find((r) => r.dataset.bout === id) as HTMLElement;
const panel = () => within(screen.getByRole("region", { name: /selected bout/i }));
const press = (key: string) => fireEvent.keyDown(within(row("b2")).getByRole("button"), { key });

/** Answer the question that comes before approving. */
function approve() {
  fireEvent.click(screen.getByRole("button", { name: /approve segmentation/i }));
  fireEvent.click(screen.getByRole("button", { name: /approve and lock/i }));
}

/** Open an existing recording at its own address. */
function renderReview() {
  return render(
    <MemoryRouter initialEntries={["/participants/p1/session/s1"]}>
      <Routes>
        <Route path="/participants/:participantId/session/:sessionId" element={<SessionPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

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
  fireEvent.click(screen.getByRole("button", { name: /find the movements/i }));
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
    undoCorrection.mockReset();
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
    expect(screen.getByRole("button", { name: /find the movements/i })).toBeInTheDocument();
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

    fireEvent.click(screen.getByRole("button", { name: /find the movements/i }));

    await waitFor(() => expect(segmentSession).toHaveBeenCalledWith("s1", ["DNS", "STDUP", "UPS", "WAK"], true),
    );
    expect(await screen.findByText(/2 bouts/i)).toBeInTheDocument();
    expect(screen.getByText(/1 flagged and not checked/i)).toBeInTheDocument();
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
    expect(screen.getByRole("button", { name: /find the movements/i })).toBeDisabled();

    fireEvent.click(screen.getByLabelText("Level walking"));
    fireEvent.click(screen.getByLabelText("Stair descent"));
    fireEvent.click(screen.getByRole("button", { name: /find the movements/i }));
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

    fireEvent.click(screen.getByRole("button", { name: /find the movements/i }));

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
    expect(screen.queryByRole("button", { name: /find the movements/i })).not.toBeInTheDocument();
  });

  it("sorts bouts least-certain first (E2), says so, and starts on the first", async () => {
    await getToReview();
    // b2 (0.40 confidence) starts later than b1 (0.91 confidence) but must render first.
    expect(rows().map((r) => r.dataset.bout)).toEqual(["b2", "b1"]);
    expect(screen.getByLabelText("Order")).toHaveDisplayValue("Least certain first");
    expect(row("b2")).toHaveAttribute("aria-current", "true");
  });

  it("renders the segmentation timeline once bouts exist (E1)", async () => {
    await getToReview();
    expect(screen.getByRole("list", { name: /segmentation timeline/i })).toBeInTheDocument();
  });

  it("relabels a bout, says it is saved, and offers to undo it", async () => {
    await getToReview();
    correctBout.mockResolvedValue({
      bouts: [
        { ...TWO_BOUTS.bouts[1], task: "UPS", corrected: true, checked: true, original_task: "DNS" },
      ],
      removed_bout_ids: [],
      undo: { op: "relabel", start_ms: 2000 },
    });
    fireEvent.click(panel().getByRole("button", { name: /stair ascent/i }));
    await waitFor(() =>
      expect(correctBout).toHaveBeenCalledWith("s1", "b2", { op: "relabel", task: "UPS" }),
    );
    expect(await screen.findByText(/saved.*now stair ascent/i)).toBeInTheDocument();
    expect(within(row("b2")).getByText("Corrected")).toBeInTheDocument();
    expect(panel().getByText(/model said stair descent/i)).toBeInTheDocument();

    undoCorrection.mockResolvedValue({
      bouts: [TWO_BOUTS.bouts[1]],
      removed_bout_ids: [],
      undo: null,
    });
    fireEvent.click(panel().getByRole("button", { name: /undo relabel at 2.00 s/i }));
    await waitFor(() => expect(within(row("b2")).getByText("Flagged")).toBeInTheDocument());
    expect(undoCorrection).toHaveBeenCalledWith("s1");
    expect(screen.queryByRole("button", { name: /undo/i })).not.toBeInTheDocument();
  });

  it("ignores a second press while the first is being saved", async () => {
    await getToReview();
    correctBout.mockReturnValue(new Promise(() => undefined));
    fireEvent.click(panel().getByRole("button", { name: /stair ascent/i }));
    fireEvent.click(panel().getByRole("button", { name: /stair ascent/i }));
    expect(await screen.findByText("Saving…")).toBeInTheDocument();
    expect(correctBout).toHaveBeenCalledTimes(1);
  });

  it("reviews by keyboard: move, check and go on, exclude, but never while typing", async () => {
    await getToReview();
    correctBout.mockResolvedValue({ bouts: [], removed_bout_ids: [], undo: null });
    within(row("b2")).getByRole("button").focus();
    press("ArrowDown");
    expect(row("b1")).toHaveAttribute("aria-current", "true");
    press("k");
    expect(row("b2")).toHaveAttribute("aria-current", "true");

    press("c");
    expect(screen.getByText("1 of 2 checked")).toBeInTheDocument();
    expect(row("b1")).toHaveAttribute("aria-current", "true");
    await waitFor(() => expect(correctBout).toHaveBeenCalledWith("s1", "b2", { op: "check" }));

    fireEvent.keyDown(panel().getByLabelText(/split at/i), { key: "x" });
    expect(correctBout).toHaveBeenCalledTimes(1);
    press("x");
    await waitFor(() =>
      expect(correctBout).toHaveBeenLastCalledWith("s1", "b1", { op: "exclude", reason: "artefact" }),
    );
  });

  it("takes a checked mark back when it could not be saved", async () => {
    await getToReview();
    correctBout.mockRejectedValue(new ApiError(503, "internal", "The server is busy.", []));
    press("c");
    expect(await screen.findByRole("alert")).toHaveTextContent(/2.00 s was not saved.*busy/i);
    expect(screen.getByText("0 of 2 checked")).toBeInTheDocument();
  });

  it("names both movements of a close call", async () => {
    getSession.mockResolvedValue({
      ...TWO_BOUTS,
      bouts: [{ ...TWO_BOUTS.bouts[1], flag_reasons: ["narrow_lead"], runner_up: "WAK" }],
    });
    renderReview();
    expect(
      await screen.findByText("Close call: Stair descent or Level walking?"),
    ).toBeInTheDocument();
  });

  it("zooms in on the selected bout and back out", async () => {
    getSession.mockResolvedValue({
      ...TWO_BOUTS,
      bouts: [TWO_BOUTS.bouts[1], { ...TWO_BOUTS.bouts[0], start_ms: 30000, end_ms: 40000 }],
    });
    renderReview();
    const plot = await screen.findByRole("img", { name: /soleus/i });
    const whole = plot.getAttribute("viewBox");
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(plot.getAttribute("viewBox")).not.toBe(whole);
    // 0 to 20 s is on screen, so the bout from 30 s is not drawn.
    expect(document.querySelectorAll(".timeline-track .timeline-bout")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Whole recording" }));
    expect(plot.getAttribute("viewBox")).toBe(whole);
  });

  it("offers only the corrections the backend would accept", async () => {
    getSession.mockResolvedValue({ ...TWO_BOUTS, calibrated_tasks: ["DNS", "WAK"] });
    renderReview();
    await screen.findByText(/2 bouts/i);
    expect(panel().getByRole("button", { name: /sit to stand/i })).toBeDisabled();
    expect(panel().getByRole("button", { name: /level walking/i })).toBeEnabled();
    // The other bout touches this one but is a different task.
    expect(panel().queryByRole("button", { name: /merge/i })).not.toBeInTheDocument();
  });

  it("splits at a time in seconds, sent as a window index", async () => {
    await getToReview();
    correctBout.mockResolvedValue({ bouts: [], removed_bout_ids: [], undo: null });
    fireEvent.click(row("b1"));
    fireEvent.change(panel().getByLabelText(/split at/i), { target: { value: "0.5" } });
    fireEvent.click(panel().getByRole("button", { name: "Split" }));
    await waitFor(() =>
      expect(correctBout).toHaveBeenCalledWith("s1", "b1", { op: "split", at_window: 4 }),
    );
  });

  it("does not call an unreviewed bout verified, and puts flags into words", async () => {
    await getToReview();
    expect(screen.queryByText(/verified/i)).not.toBeInTheDocument();
    expect(within(row("b1")).getByText("No flag")).toBeInTheDocument();
    expect(screen.getByText("Low confidence")).toBeInTheDocument();
  });

  it("shows the muscle signals and highlights the selected bout", async () => {
    await getToReview();
    expect(await screen.findByRole("img", { name: /soleus: highest activity 100%/i })).toBeInTheDocument();
    expect(screen.getByText(/no usable signal/i)).toBeInTheDocument();
    const before = document.querySelector(".traces__active")?.getAttribute("x");
    fireEvent.click(row("b1"));
    expect(document.querySelector(".traces__active")?.getAttribute("x")).not.toBe(before);
  });

  it("lists the muscles in montage order, whatever order the database returns", async () => {
    await getToReview();
    await screen.findByRole("img", { name: /soleus/i });
    const names = [...document.querySelectorAll(".traces .time-row__label")].map((l) => l.textContent);
    expect(names.indexOf("rectus femoris")).toBeLessThan(names.indexOf("soleus"));
    expect(names).toContain("rectus femoris");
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

  it("selects a bout from the timeline, and offers the clicked time as the split point", async () => {
    await getToReview();
    fireEvent.click(document.querySelector(".timeline-bout__hit") as HTMLElement);
    expect(row("b1")).toHaveClass("bout-row--active");

    const plot = await screen.findByRole("img", { name: /soleus/i });
    vi.spyOn(plot, "getBoundingClientRect").mockReturnValue({ left: 0, width: 3200 } as DOMRect);
    fireEvent.click(plot, { clientX: 640 });
    // 0.64 s is nearest to the window that starts at 0.625 s.
    expect(panel().getByLabelText(/split at/i)).toHaveValue(0.625);
  });

  it("can list the bouts as recorded", async () => {
    await getToReview();
    fireEvent.change(screen.getByLabelText("Order"), { target: { value: "time" } });
    expect(rows().map((r) => r.dataset.bout)).toEqual(["b1", "b2"]);
  });

  it("excludes a bout, moves on, and can bring it back", async () => {
    await getToReview();
    correctBout.mockResolvedValue({
      bouts: [{ ...TWO_BOUTS.bouts[1], excluded: true, exclusion_reason: "transition" }],
      removed_bout_ids: [],
      undo: { op: "exclude", start_ms: 2000 },
    });
    fireEvent.change(panel().getByLabelText(/exclude as/i), { target: { value: "transition" } });
    fireEvent.click(panel().getByRole("button", { name: "Exclude" }));
    await waitFor(() =>
      expect(correctBout).toHaveBeenCalledWith("s1", "b2", { op: "exclude", reason: "transition" }),
    );
    await waitFor(() => expect(row("b1")).toHaveAttribute("aria-current", "true"));
    expect(within(row("b2")).getByText("transition")).toBeInTheDocument();

    fireEvent.click(row("b2"));
    expect(panel().queryByRole("button", { name: "Split" })).not.toBeInTheDocument();
    fireEvent.click(panel().getByRole("button", { name: /bring back/i }));
    await waitFor(() => expect(correctBout).toHaveBeenLastCalledWith("s1", "b2", { op: "restore" }));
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

    fireEvent.click(panel().getByRole("button", { name: /sit to stand/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/not a task this participant/i);
    expect(screen.getByText(/2 bouts/i)).toBeInTheDocument();
  });

  it("approves the segmentation and locks further corrections", async () => {
    await getToReview();

    approveSession.mockResolvedValue({ ...TWO_BOUTS.session, status: "approved" });

    fireEvent.click(screen.getByRole("button", { name: /approve segmentation/i }));
    const question = within(screen.getByRole("dialog"));
    expect(question.getByText(/locks all 2 bouts/i)).toBeInTheDocument();
    expect(question.getByText(/2 bouts are not marked as checked, 1 of them flagged/i)).toBeInTheDocument();
    fireEvent.click(question.getByRole("button", { name: /keep reviewing/i }));
    expect(approveSession).not.toHaveBeenCalled();
    approve();

    await waitFor(() => expect(approveSession).toHaveBeenCalledWith("s1", false));
    expect(await screen.findByText(/approved segmentation/i)).toBeInTheDocument();
    expect(panel().queryByRole("button", { name: /split|exclude|checked/i })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /approve segmentation/i }),
    ).not.toBeInTheDocument();
  });

  it("lets the reviewer state that every bout was checked, once each one is", async () => {
    await getToReview();
    correctBout.mockResolvedValue({ bouts: [], removed_bout_ids: [], undo: null });
    approveSession.mockResolvedValue({ ...TWO_BOUTS.session, status: "approved" });
    const statement = screen.getByRole("checkbox", { name: /i checked every bout/i });
    expect(statement).toBeDisabled();
    press("c");
    press("c");
    expect(statement).toBeEnabled();
    fireEvent.click(statement);
    approve();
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
    expect(segmentSession).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /replace the bouts/i }));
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
          cci_knee: { value: 42.3, windows_used: 6, windows_total: 8 },
          cci_ankle: { value: null, windows_used: 0, windows_total: 8 },
          model_confidence_mean: 0.91,
          correction_rate_pct: 0,
        },
      ],
    });

    approve();
    await waitFor(() => expect(approveSession).toHaveBeenCalled());

    expect(await screen.findByRole("cell", { name: /42\.3\s*6 of 8 windows/ })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: /—\s*0 of 8 windows/ })).toBeInTheDocument();

    // Found on the deployed app: an unabbreviated TaskBadge renders the label itself, and the
    // label was printed again beside it -- "Level walking Level walking".
    const summary = screen.getByRole("table", { name: /summary by movement/i });
    expect(within(summary).getByRole("rowheader").textContent).toBe("Level walking");
    // A muscle with no usable calibration stays a dash, and the measure can be switched.
    const muscle = () => screen.getByRole("row", { name: /^ch3/ });
    expect(muscle()).toHaveTextContent("ch3—");
    fireEvent.click(screen.getByRole("button", { name: /time active/i }));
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

    approve();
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
  it("says what is wrong with a file and does not send it", async () => {
    checkRecording.mockResolvedValue(["This was recorded at about 1000 Hz."]);
    renderPage();
    fireEvent.change(await screen.findByLabelText(/session recording csv/i), {
      target: { files: [new File(["x"], "a.csv")] },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(/1000 Hz/);
    expect(screen.getByRole("button", { name: "Upload" })).toBeDisabled();
    expect(signUpload).not.toHaveBeenCalled();
  });

  it("shows how much of the file has been sent", async () => {
    signUpload.mockResolvedValue({ object_name: "o", upload_url: "u" });
    putToSignedUrl.mockReturnValue(new Promise(() => undefined));
    renderPage();
    upload(new File(["x"], "a.csv"));
    await waitFor(() => expect(putToSignedUrl).toHaveBeenCalled());
    act(() => (putToSignedUrl.mock.calls[0][3] as (share: number) => void)(0.4));
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "40");
  });

  it("says what a missing calibration changes, and lets the upload go on", async () => {
    getActiveCalibration.mockRejectedValue(new ApiError(412, "not_calibrated", "None.", []));
    renderPage();
    expect(await screen.findByText(/you can go on without one/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/session recording csv/i)).toBeInTheDocument();
    expect(screen.queryByText("Calibrate")).not.toBeInTheDocument();
  });

  it("asks for a new calibration when the last one could not be used", async () => {
    getActiveCalibration.mockResolvedValue({ ood_flag: true });
    renderPage();
    expect(await screen.findByRole("link", { name: /go to calibration/i })).toHaveAttribute(
      "href",
      "/participants/p1/calibration",
    );
  });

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
    fireEvent.click(await screen.findByRole("button", { name: /find the movements/i }));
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

    expect(await screen.findByText(/1 bout · 1 flagged and not checked/i)).toBeInTheDocument();
    expect(screen.getByText(/model said stair descent/i)).toBeInTheDocument();
    expect(getSession).toHaveBeenCalledWith("s1");
  });

  it("sorts least-certain first and leaves out the upload form", async () => {
    getSession.mockResolvedValue({
      ...REOPENED,
      bouts: [{ ...REOPENED.bouts[0], id: "sure", mean_confidence: 0.95, flag_reasons: [] }, ...REOPENED.bouts],
    });
    renderReopened();
    await screen.findByText(/2 bouts/i);
    expect(rows()[0].dataset.bout).toBe("b1");
    expect(screen.queryByRole("button", { name: /^upload$/i })).not.toBeInTheDocument();
  });

  it("surfaces a refusal rather than rendering an empty screen", async () => {
    getSession.mockRejectedValue(new ApiError(404, "not_found", "No such session.", []));
    renderReopened();

    expect(await screen.findByText(/no such session/i)).toBeInTheDocument();
  });
});
