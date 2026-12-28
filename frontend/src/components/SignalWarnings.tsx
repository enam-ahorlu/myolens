/** Faults the backend found in an uploaded recording, in words a clinician can act on.
 *
 * Advice, never a refusal: the recording can still be used, but its results deserve less trust. */

import type { SignalWarningOut } from "../lib/api";

const ADVICE: Record<string, string> = {
  dead: "has almost no signal. Check that the electrode and its cable were connected.",
  hum: "carries strong mains hum. Check the electrode's contact and keep cables away from power leads.",
  clipping: "often reaches the amplifier's limit. Check for a loose electrode, or lower the gain.",
  copied: "is almost identical to another channel. Check the export for a repeated column.",
  units: "The values do not look like millivolts. Check the units of the export.",
};

export function SignalWarnings({ warnings }: { warnings?: SignalWarningOut[] }) {
  if (!warnings || warnings.length === 0) return null;
  return (
    <div role="status">
      <p>
        <strong>Check this recording.</strong> The signal has faults that can lower accuracy.
      </p>
      <ul>
        {warnings.map(({ fault, channel }) => (
          <li key={`${fault}-${channel}`}>
            {channel && <strong>{channel}</strong>} {ADVICE[fault] ?? fault}
          </li>
        ))}
      </ul>
    </div>
  );
}
