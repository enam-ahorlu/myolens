/** Shown while the server works through a recording: what it is doing, and that it has not stopped. */

import { useEffect, useState } from "react";
import { formatDuration } from "../lib/format";

export function Working({ seconds }: { seconds: number }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="working">
      <progress aria-label="Finding the movements" />
      <p role="status">
        <strong>Finding the movements in {formatDuration(seconds)} of signal.</strong> MyoLens cleans
        the nine signals, names the movement every eighth of a second, and joins those into bouts.
      </p>
      <p className="muted">
        This takes seconds for a short recording and can take a minute for a long one. Keep this page
        open.
        <span aria-hidden="true"> {elapsed} s so far.</span>
      </p>
    </div>
  );
}
