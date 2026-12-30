/** Three muscles of the demonstration recording, faint, behind the top of a page. Scenery only. */

import { DEMO_MUSCLES } from "../lib/demoPicture";

export function Ridges() {
  return (
    <svg
      className="ridges"
      viewBox="0 0 1000 150"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      {[0, 3, 4].map((muscle, row) => (
        <path key={muscle} d={DEMO_MUSCLES[muscle].path} transform={`translate(0 ${row * 25})`} />
      ))}
    </svg>
  );
}
