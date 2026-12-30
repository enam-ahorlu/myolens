/**
 * The nine electrode positions drawn on one leg, front and back.
 *
 * Seven of the spots are worked out from the published rule, as a fraction of the line between two
 * landmarks, not placed by eye. The lower tibialis anterior and the medial gastrocnemius have no
 * published distance, so those two are placed by eye.
 */

import { useState } from "react";
import { PLACEMENT } from "../lib/montage";

type Point = [number, number];

const WIDTH = 140;

// Landmarks on the left leg seen from the front, so the outer side is to the right.
const HIP_BONE: Point = [76, 30];
const KNEECAP_TOP: Point = [66, 205];
const OUTER_KNEE: Point = [90, 222];
const INNER_KNEE: Point = [46, 222];
const FIBULA_TOP: Point = [87, 240];
const INNER_ANKLE: Point = [55, 380];
const SITTING_BONE: Point = [54, 72];
const HEEL: Point = [66, 396];

const along = (a: Point, b: Point, share: number): Point => [
  a[0] + (b[0] - a[0]) * share,
  a[1] + (b[1] - a[1]) * share,
];

/** In montage order. */
const SPOTS: { view: "front" | "back"; at: Point }[] = [
  { view: "front", at: along(HIP_BONE, OUTER_KNEE, 1 / 6) },
  { view: "front", at: along(HIP_BONE, KNEECAP_TOP, 1 / 2) },
  { view: "front", at: along(HIP_BONE, INNER_KNEE, 0.8) },
  { view: "back", at: along(SITTING_BONE, INNER_KNEE, 1 / 2) },
  { view: "front", at: along(FIBULA_TOP, INNER_ANKLE, 1 / 3) },
  { view: "front", at: along(FIBULA_TOP, INNER_ANKLE, 0.54) },
  { view: "back", at: along(FIBULA_TOP, HEEL, 1 / 3) },
  { view: "back", at: [52, 280] },
  { view: "back", at: along(INNER_KNEE, INNER_ANKLE, 2 / 3) },
];

const LEG =
  "M88 12 C112 34 114 78 107 122 C103 160 95 188 94 214 C93 236 102 256 100 284 C97 320 84 344 81 374";
const INNER = "C53 344 38 318 38 284 C37 256 45 238 44 216 C42 186 28 140 28 84 C28 56 32 34 38 12";
const FRONT = `${LEG} C81 388 88 396 88 406 C84 414 56 414 50 406 C50 394 55 386 55 374 ${INNER} Z`;
const BACK = `${LEG} C80 388 83 394 80 402 C74 410 58 410 53 402 C51 394 55 386 55 374 ${INNER} Z`;

export function LegDrawing() {
  const [leg, setLeg] = useState<"left" | "right">("left");
  return (
    <figure className="leg">
      <div className="segmented" role="group" aria-label="Leg shown">
        {(["left", "right"] as const).map((side) => (
          <button key={side} type="button" aria-pressed={leg === side} onClick={() => setLeg(side)}>
            {side === "left" ? "Left leg" : "Right leg"}
          </button>
        ))}
      </div>
      <div className="leg__views">
        {(["front", "back"] as const).map((view) => {
          // Turning round swaps the sides, and so does changing legs.
          const mirrored = (view === "back") !== (leg === "right");
          return (
            <svg
              key={view}
              viewBox={`0 0 ${WIDTH} 436`}
              role="img"
              aria-label={`The ${leg} leg from the ${view}, with the numbered positions from the table`}
            >
              <g transform={mirrored ? `matrix(-1 0 0 1 ${WIDTH} 0)` : undefined}>
                <path className="leg__shape" d={view === "front" ? FRONT : BACK} />
                {view === "front" ? (
                  <path
                    className="leg__line"
                    d="M66 204 C80 204 82 232 67 235 C52 232 53 204 66 204 M66 28 L84 25"
                  />
                ) : (
                  <path
                    className="leg__line"
                    d="M32 92 C52 108 84 106 108 86 M48 224 C62 230 78 230 92 224 M61 340 L62 384 M74 340 L73 384"
                  />
                )}
              </g>
              {SPOTS.map((spot, index) =>
                spot.view === view ? (
                  <g
                    key={PLACEMENT[index].channel}
                    className={PLACEMENT[index].uncertain ? "leg__spot leg__spot--unsure" : "leg__spot"}
                    transform={`translate(${mirrored ? WIDTH - spot.at[0] : spot.at[0]} ${spot.at[1]})`}
                  >
                    <title>{PLACEMENT[index].channel}</title>
                    <circle r="10" />
                    <text textAnchor="middle" dy="0.35em">
                      {index + 1}
                    </text>
                  </g>
                ) : null,
              )}
              <text className="leg__view" x={WIDTH / 2} y="430" textAnchor="middle">
                {view === "front" ? "Front" : "Back"}
              </text>
            </svg>
          );
        })}
      </div>
    </figure>
  );
}
