/** The questions about an export in another layout: which column holds what, and in which unit. */

import type { UploadKind } from "../lib/api";
import { describe, rateOf, type Answers, type Layout } from "../lib/importLayout";
import { PLACEMENT } from "../lib/montage";

export function ImportForm({
  layout,
  kind,
  answers,
  kept,
  onChange,
  disabled,
  id = "import",
  files = 1,
}: {
  layout: Layout;
  kind: UploadKind;
  answers: Answers;
  /** These answers were given for an earlier file with the same columns. */
  kept: boolean;
  onChange: (answers: Answers) => void;
  disabled: boolean;
  /** Tells two of these on one page apart. */
  id?: string;
  /** How many files this describes. */
  files?: number;
}) {
  const set = (change: Partial<Answers>) => onChange({ ...answers, ...change });
  const result = describe(layout, kind, answers);
  const rate =
    typeof answers.time === "number" ? rateOf(layout, answers.time, answers.time_unit) : null;

  const options = (numericOnly: boolean) =>
    layout.columns
      .filter((c) => !numericOnly || c.numeric)
      .map((c) => (
        <option key={c.index} value={c.index}>
          {c.index + 1}: {c.name || "no name"} ({c.sample || "empty"})
        </option>
      ));
  const chosen = (value: string) => (value === "" ? "" : Number(value));

  return (
    <fieldset className="import" disabled={disabled}>
      <legend>
        What do the columns hold{files > 1 ? ` in these ${files} files` : ""}?
      </legend>
      <p className="muted">
        {kept
          ? "Filled in with your answers for the last file with these columns. Check that the electrodes were connected the same way."
          : "This file has its own layout. MyoLens can read it once you say which column is which. It never guesses the muscles, because a mix-up would not show in the results."}
      </p>
      <div className="import__grid">
        {PLACEMENT.map(({ channel }, i) => (
          <div className="field" key={channel}>
            <label htmlFor={`${id}-${i}`}>{channel[0].toUpperCase() + channel.slice(1)}</label>
            <select
              id={`${id}-${i}`}
              value={answers.muscles[i]}
              onChange={(e) =>
                set({ muscles: answers.muscles.map((m, j) => (j === i ? chosen(e.target.value) : m)) })
              }
            >
              <option value="">Choose a column</option>
              {options(true)}
            </select>
          </div>
        ))}
        <div className="field">
          <label htmlFor={`${id}-time`}>Time</label>
          <select
            id={`${id}-time`}
            value={answers.time}
            onChange={(e) =>
              set({ time: e.target.value === "none" ? "none" : chosen(e.target.value) })
            }
          >
            <option value="">Choose a column</option>
            <option value="none">There is no time column</option>
            {options(true)}
          </select>
        </div>
        {answers.time === "none" ? (
          <div className="field">
            <label htmlFor={`${id}-rate`}>Samples per second</label>
            <input
              id={`${id}-rate`}
              type="number"
              step="any"
              value={answers.rate_hz}
              onChange={(e) => set({ rate_hz: e.target.value })}
            />
          </div>
        ) : (
          <div className="field">
            <label htmlFor={`${id}-time-unit`}>Time is in</label>
            <select
              id={`${id}-time-unit`}
              value={answers.time_unit}
              onChange={(e) => set({ time_unit: e.target.value as Answers["time_unit"] })}
            >
              <option value="s">seconds</option>
              <option value="ms">milliseconds</option>
            </select>
          </div>
        )}
        <div className="field">
          <label htmlFor={`${id}-unit`}>Signals are in</label>
          <select
            id={`${id}-unit`}
            value={answers.unit}
            onChange={(e) => set({ unit: e.target.value as Answers["unit"] })}
          >
            <option value="">Choose a unit</option>
            <option value="V">volts (V)</option>
            <option value="mV">millivolts (mV)</option>
            <option value="uV">microvolts (µV)</option>
          </select>
        </div>
        {kind === "calibration" && (
          <div className="field">
            <label htmlFor={`${id}-label`}>Movement</label>
            <select
              id={`${id}-label`}
              value={answers.label}
              onChange={(e) => set({ label: chosen(e.target.value) })}
            >
              <option value="">Choose a column</option>
              {options(false)}
            </select>
          </div>
        )}
      </div>
      {kind === "calibration" && (
        <p className="muted">
          A calibration needs a column that names the movement in each row: WAK for level walking, UPS
          for stair ascent, DNS for stair descent or STDUP for sit to stand.
        </p>
      )}
      <p role="status">
        {"missing" in result
          ? result.missing
          : `Ready. ${Math.round(result.format.rate_hz ?? rate ?? 0)} samples a second${
              Math.abs((result.format.rate_hz ?? rate ?? 0) / 1920 - 1) < 1e-3
                ? "."
                : ", which MyoLens converts to 1920."
            }`}
      </p>
    </fieldset>
  );
}
