/** Dates as "30 Dec 2026, 08:36": the same for every reader, whatever their browser's region. */

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

export function formatDate(iso: string): string {
  return DAY.format(new Date(iso));
}

export function formatDateTime(iso: string): string {
  return `${formatDate(iso)}, ${TIME.format(new Date(iso))}`;
}
