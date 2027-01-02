/** Downloads approved recordings as tables, for one recording, a participant or everyone. */

import { useState } from "react";
import { ApiError } from "../lib/api";
import { collect, movementsCsv, resultsCsv, saveFile, type ExportTable } from "../lib/dataExport";
import { Icon } from "./Icon";

const TABLES: Record<ExportTable, { label: string; build: typeof resultsCsv }> = {
  results: { label: "Results (CSV)", build: resultsCsv },
  movements: { label: "Movement times (CSV)", build: movementsCsv },
};

export function DataDownload({
  sessions,
  name,
}: {
  sessions: { id: string; participant_id: string }[];
  /** Goes into the file name. */
  name: string;
}) {
  const [busy, setBusy] = useState<ExportTable | null>(null);
  const [done, setDone] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function download(table: ExportTable) {
    setError(null);
    setDone(0);
    setBusy(table);
    try {
      const text = TABLES[table].build(await collect(sessions, setDone));
      // The mark at the start makes Excel read the file as UTF-8.
      saveFile(new Blob(["\uFEFF", text], { type: "text/csv" }), `myolens-${name}-${table}.csv`);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not prepare the data. Please try again.",
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <div className="row">
        {(Object.keys(TABLES) as ExportTable[]).map((table) => (
          <button
            key={table}
            type="button"
            className="button button--secondary"
            onClick={() => void download(table)}
            disabled={busy !== null}
          >
            <Icon name="download" /> {TABLES[table].label}
          </button>
        ))}
      </div>
      {busy && (
        <p role="status">
          {sessions.length === 1 ? "Preparing…" : `Preparing… ${done} of ${sessions.length}`}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
