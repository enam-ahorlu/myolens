/** The sign-in page's picture: what MyoLens does, shown on its own demonstration recording. */

import { DEMO_BOUTS, DEMO_MUSCLES } from "../lib/demoPicture";
import { TASK_COLOUR_VAR, type Task } from "../lib/tasks";

/** Shorter than the product's own names, to fit a three second movement. */
const SHORT: Record<Task, string> = {
  DNS: "Stairs down",
  STDUP: "Sit to stand",
  UPS: "Stairs up",
  WAK: "Walking",
};

/** Each signal takes the colour of the movement under it, changing exactly where the movement does. */
const STOPS = DEMO_BOUTS.flatMap(({ task, start, end }) =>
  [start, end].map((at, i) => (
    <stop key={`${start}-${i}`} offset={at / 1000} stopColor={TASK_COLOUR_VAR[task]} />
  )),
);

export function DemoPicture() {
  return (
    <figure className="demo">
      <div className="demo__muscles" aria-hidden="true">
        {DEMO_MUSCLES.map(({ name, path }) => (
          <div key={name} className="demo__muscle">
            <svg viewBox="0 0 1000 100" preserveAspectRatio="none" focusable="false">
              <defs>
                <linearGradient id={`demo-${name.replace(/ /g, "-")}`} gradientUnits="userSpaceOnUse" x2="1000">
                  {STOPS}
                </linearGradient>
              </defs>
              <path d={path} fill={`url(#demo-${name.replace(/ /g, "-")})`} />
            </svg>
            <span>{name}</span>
          </div>
        ))}
      </div>
      <div className="demo__bouts" aria-hidden="true">
        {DEMO_BOUTS.map(({ task, start, end }) => (
          <span key={start} style={{ flexGrow: end - start, backgroundColor: TASK_COLOUR_VAR[task] }}>
            {SHORT[task]}
          </span>
        ))}
      </div>
      <figcaption>
        A 27 second demonstration recording: six of the nine muscles, and the movements MyoLens found.
      </figcaption>
    </figure>
  );
}
