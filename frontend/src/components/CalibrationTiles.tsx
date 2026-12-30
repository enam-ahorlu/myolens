/** Which of the four movements this person is calibrated for (B3), one tile each. */

import type { TaskCalibrationOut } from "../lib/api";
import { TASKS, TASK_LABEL } from "../lib/tasks";
import { StatusChip, type StatusTone } from "./StatusChip";

const CALIBRATION_STATUS: Record<string, { tone: StatusTone; label: string }> = {
  calibrated: { tone: "verified", label: "Calibrated" },
  insufficient: { tone: "advisory", label: "Insufficient" },
  not_attempted: { tone: "excluded", label: "Not attempted" },
};

export function CalibrationTiles({
  perTask,
  counts = false,
}: {
  perTask?: Record<string, TaskCalibrationOut>;
  /** Also say how much was recorded. */
  counts?: boolean;
}) {
  return (
    <ul className="tiles" aria-label="Calibration status">
      {TASKS.map((task) => {
        const summary = perTask?.[task];
        const status = summary?.status ?? "not_attempted";
        const { tone, label } = CALIBRATION_STATUS[status] ?? { tone: "excluded", label: status };
        return (
          <li key={task} className="tile">
            <strong>{TASK_LABEL[task]}</strong>
            <StatusChip tone={tone} label={label} />
            {counts && (
              <span className="muted">
                {summary?.window_count ?? 0} windows in {summary?.block_count ?? 0} blocks
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
