/** Where this recording stands on the way from calibration to results. */

import { Icon } from "./Icon";

const STEPS = ["Calibrate", "Upload", "Review", "Results"] as const;

export function RecordingSteps({
  current,
  calibrated = true,
}: {
  current: (typeof STEPS)[number];
  calibrated?: boolean;
}) {
  const steps = calibrated ? STEPS : STEPS.slice(1);
  const at = steps.indexOf(current);
  return (
    <ol className="journey" aria-label="Steps">
      {steps.map((step, index) => (
        <li
          key={step}
          className={index < at ? "journey__done" : undefined}
          aria-current={index === at ? "step" : undefined}
        >
          <span className="journey__mark" aria-hidden="true">
            {index < at ? <Icon name="check" size={14} /> : index + 1}
          </span>
          {step}
          {index < at && <span className="visually-hidden"> (done)</span>}
        </li>
      ))}
    </ol>
  );
}
