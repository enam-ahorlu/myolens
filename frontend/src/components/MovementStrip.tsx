/**
 * A recording in miniature: its movements in order, in the timeline's own colours. It fetches its
 * own bouts, so a list appears at once and the strips fill in. Without them the row still says
 * everything it said before.
 */

import { useEffect, useState } from "react";
import { api, type BoutOut } from "../lib/api";
import { taskName } from "../lib/review";
import { TASK_COLOUR_VAR, isTask } from "../lib/tasks";

export function MovementStrip({ sessionId }: { sessionId: string }) {
  const [bouts, setBouts] = useState<BoutOut[]>([]);

  useEffect(() => {
    let cancelled = false;
    api
      .getSession(sessionId)
      .then((result) => {
        if (!cancelled) setBouts([...result.bouts].sort((a, b) => a.start_ms - b.start_ms));
      })
      // Decoration: the recording's own page reports a failure to load it.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  const kept = bouts.filter((bout) => !bout.excluded);
  const names = [...new Set(kept.map((bout) => taskName(bout.task).toLowerCase()))];
  if (kept.length === 0) return <span className="strip" />;
  return (
    <span className="strip" role="img" aria-label={`Movements: ${names.join(", ")}`}>
      {bouts.map((bout) => (
        <span
          key={bout.id}
          style={{
            flexGrow: bout.end_ms - bout.start_ms,
            backgroundColor:
              !bout.excluded && isTask(bout.task) ? TASK_COLOUR_VAR[bout.task] : undefined,
          }}
        />
      ))}
    </span>
  );
}
