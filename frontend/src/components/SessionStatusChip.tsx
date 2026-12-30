import { StatusChip, type StatusTone } from "./StatusChip";

/** A recording's place in the workflow, in the same tinted-chip register every other status
 * in the product uses. "Approved" is verified because it is the state a human signed off on;
 * the two before it are advisory because they are states still awaiting one. */
const SESSION_STATUS: Record<string, { tone: StatusTone; label: string }> = {
  uploaded: { tone: "advisory", label: "Awaiting segmentation" },
  segmented: { tone: "advisory", label: "Awaiting review" },
  approved: { tone: "verified", label: "Approved" },
};

export function SessionStatusChip({ status }: { status: string }) {
  const entry = SESSION_STATUS[status] ?? { tone: "excluded" as StatusTone, label: status };
  return <StatusChip tone={entry.tone} label={entry.label} />;
}
