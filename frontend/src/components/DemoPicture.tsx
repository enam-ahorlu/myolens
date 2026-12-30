/** The sign-in page's picture: what MyoLens does, shown on its own demonstration recording. */

import { DEMO_BOUTS, DEMO_MUSCLES } from "../lib/demoPicture";
import { TASK_LABEL, type Task } from "../lib/tasks";

/** The movement colours, lightened for lines on the dark page. */
const LINE: Record<Task, string> = {
  DNS: "var(--task-dns-line)",
  STDUP: "var(--task-stdup-line)",
  UPS: "var(--task-ups-line)",
  WAK: "var(--task-wak-line)",
};

/** Rows stand this far apart and rise this high, so each overlaps the one behind it. */
const STEP = 46;
const RISE = 0.92;
const TOP = 100 * RISE;
const HEIGHT = TOP + STEP * (DEMO_MUSCLES.length - 1) + 2;

/** The same points joined by curves: each point bends the line, and the middles between lie on it. */
function curve(path: string): string {
  const points = path
    .slice(1)
    .split("L")
    .map((point) => point.replace("Z", "").trim().split(/[ ,]+/).map(Number))
    // The first and last only close the shape along its base, which the frame hides.
    .slice(1, -1);
  const [first, ...rest] = points;
  const bends = rest
    .slice(0, -1)
    .map(([x, y], i) => `Q${x} ${y} ${(x + rest[i + 1][0]) / 2} ${(y + rest[i + 1][1]) / 2}`);
  return `M-9 110L-9 ${first[1]}L${first.join(" ")}${bends.join("")}L1009 ${rest[rest.length - 1][1]}L1009 110`;
}

export function DemoPicture() {
  return (
    <figure className="demo">
      <div className="demo__plot" aria-hidden="true">
        <ul>
          {DEMO_MUSCLES.map(({ name }, row) => (
            <li key={name} style={{ top: `${((TOP + STEP * row) / HEIGHT) * 100}%` }}>
              {name}
            </li>
          ))}
        </ul>
        <svg viewBox={`0 0 1000 ${HEIGHT}`} preserveAspectRatio="none" focusable="false">
          <defs>
            {/* Each signal takes the colour of its movement, changing exactly where that does. */}
            <linearGradient id="demo-line" gradientUnits="userSpaceOnUse" x2="1000">
              {DEMO_BOUTS.flatMap(({ task, start, end }) =>
                [start, end].map((at) => (
                  <stop key={`${start}-${at}`} offset={at / 1000} stopColor={LINE[task]} />
                )),
              )}
            </linearGradient>
          </defs>
          {DEMO_MUSCLES.map(({ name, path }, row) => (
            <path
              key={name}
              d={curve(path)}
              transform={`translate(0 ${STEP * row}) scale(1 ${RISE})`}
              stroke="url(#demo-line)"
            />
          ))}
        </svg>
      </div>
      <div className="demo__bouts" aria-hidden="true">
        {DEMO_BOUTS.map(({ task, start, end }) => (
          <span key={start} style={{ flexGrow: end - start, borderColor: LINE[task] }}>
            {TASK_LABEL[task]}
          </span>
        ))}
      </div>
      <figcaption>
        A real 27 second recording: six of the nine muscles, and the movements MyoLens found.
      </figcaption>
    </figure>
  );
}
