/** The participant fields' options, and how a record is worded on screen. */

import type { AffectedSide, AgeBand, Participant, Sex } from "./api";

export const AGE_BANDS: AgeBand[] = ["under_18", "18_29", "30_44", "45_59", "60_74", "75_plus"];
export const SEXES: Sex[] = ["female", "male", "other", "undisclosed"];
export const SIDES: AffectedSide[] = ["left", "right", "bilateral", "none"];

export function formatBand(band: AgeBand): string {
  return band.replace("_", "-").replace("under-18", "under 18").replace("75-plus", "75+");
}

const SIDE_TEXT: Record<AffectedSide, string> = {
  left: "left side affected",
  right: "right side affected",
  bilateral: "both sides affected",
  none: "no affected side",
};

/** One line on a participant. Bare values read as "30-44 · undisclosed · none". */
export function describeParticipant(p: Participant): string {
  return [
    formatBand(p.age_band),
    p.sex === "undisclosed" ? "sex undisclosed" : p.sex,
    SIDE_TEXT[p.affected_side],
    ...(p.difficulty_band ? [`${p.difficulty_band} difficulty`] : []),
  ].join(" · ");
}
