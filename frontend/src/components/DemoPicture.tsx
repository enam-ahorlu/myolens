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

/** The movements as one band, each colour held through its middle and melting into the next. */
const MELT = 12;
const BLEND = `linear-gradient(90deg, ${DEMO_BOUTS.map(
  ({ task, start, end }, i) =>
    `${TASK_COLOUR_VAR[task]} ${(i ? start + MELT : 0) / 10}%, ` +
    `${TASK_COLOUR_VAR[task]} ${(i < DEMO_BOUTS.length - 1 ? end - MELT : 1000) / 10}%`,
).join(", ")})`;

export function DemoPicture() {
  return (
    <figure className="demo">
      <div className="demo__muscles" aria-hidden="true">
        {DEMO_MUSCLES.map(({ name, path }) => (
          <div key={name} className="demo__muscle">
            <svg viewBox="0 0 1000 100" preserveAspectRatio="none" focusable="false">
              <path d={path} />
            </svg>
            <span>{name}</span>
          </div>
        ))}
      </div>
      <div className="demo__bouts" aria-hidden="true" style={{ backgroundImage: BLEND }}>
        {DEMO_BOUTS.map(({ task, start, end }) => (
          <span key={start} style={{ flexGrow: end - start }}>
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
