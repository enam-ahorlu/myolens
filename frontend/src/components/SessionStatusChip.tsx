import { StatusChip, type StatusTone } from "./StatusChip";

/** A recording's place in the workflow, shown as every other status in the product is. "Approved" is verified because it is the state a human signed off on;
 * the two before it wait for one, which is not a warning. */
const SESSION_STATUS: Record<string, { tone: StatusTone; label: string }> = {
  uploaded: { tone: "waiting", label: "Not labelled yet" },
  segmented: { tone: "waiting", label: "Awaiting review" },
  approved: { tone: "verified", label: "Approved" },
};

export function SessionStatusChip({ status }: { status: string }) {
  const entry = SESSION_STATUS[status] ?? { tone: "excluded" as StatusTone, label: status };
  return <StatusChip tone={entry.tone} label={entry.label} />;
}
