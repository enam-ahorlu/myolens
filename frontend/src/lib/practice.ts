/**
 * Practising without a real person's data.
 *
 * The example recording is offered only to a participant with this code, so it can never end up
 * among someone's real recordings.
 */

import calibrationUrl from "../../../backend/artifacts/demo/demo_Sub13_calibration.csv.gz?url";
import sessionUrl from "../../../backend/artifacts/demo/demo_Sub13_session.csv.gz?url";
import { api, type Participant, type UploadKind } from "./api";

export const PRACTICE_CODE = "PRACTICE";

/** The clinician's practice participant, made the first time it is asked for. */
export async function practiceParticipant(): Promise<Participant> {
  const existing = (await api.listParticipants()).find((p) => p.code === PRACTICE_CODE);
  return (
    existing ??
    api.createParticipant({
      code: PRACTICE_CODE,
      age_band: "18_29",
      sex: "undisclosed",
      affected_side: "none",
      notes: "For practising with the example recording. Not a real participant.",
    })
  );
}

export async function exampleFile(kind: UploadKind): Promise<File> {
  const response = await fetch(kind === "calibration" ? calibrationUrl : sessionUrl);
  if (!response.ok) throw new Error("example not available");
  const blob = await response.blob();
  const start = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  // Some web servers send a .gz file as compressed text, and the browser then unpacks it.
  const packed = start[0] === 0x1f && start[1] === 0x8b;
  return new File([blob], `example-${kind}.csv${packed ? ".gz" : ""}`);
}
