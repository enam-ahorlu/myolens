import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { api, type SessionMetricsOut } from "../lib/api";
import { SessionResults } from "./SessionResults";

const figure = (value: number | null, withheld = false) => ({
  value,
  windows_used: 6,
  windows_total: 8,
  withheld,
});

function metrics(reference: "calibration" | "recording", withheld: boolean): SessionMetricsOut {
  return {
    session_id: "s1",
    channels: ["sEMG: soleus"],
    flagged_count: 0,
    reference,
    tasks: [
      {
        task: "WAK",
        bout_count: 1,
        bout_duration_total_s: 9,
        amp_mean: [40],
        amp_peak: [90],
        duty_cycle: [withheld ? null : 55],
        cci_knee: withheld ? figure(null, true) : figure(42),
        cci_ankle: figure(31.5),
        model_confidence_mean: 0.9,
        correction_rate_pct: 0,
      },
    ],
  };
}

async function show(result: SessionMetricsOut) {
  vi.spyOn(api, "getSessionMetrics").mockResolvedValue(result);
  render(<SessionResults sessionId="s1" participantId="p1" />);
  await screen.findByRole("table", { name: "Summary by movement" });
}

afterEach(() => vi.restoreAllMocks());

it("leaves out what a walking recording without a calibration cannot show, and says why", async () => {
  await show(metrics("recording", true));
  expect(screen.getByText("Not shown")).toBeInTheDocument();
  expect(screen.getByText("31.5")).toBeInTheDocument();
  expect(screen.getByText(/level walking alone/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Mean strength (% of own peak)" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /time active/i })).not.toBeInTheDocument();
});

it("shows everything with a calibration", async () => {
  await show(metrics("calibration", false));
  expect(screen.queryByText("Not shown")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Mean strength (%CAL)" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /time active/i })).toBeInTheDocument();
});
