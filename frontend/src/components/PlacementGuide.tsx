/** Where each electrode goes, shown before a calibration is uploaded.
 *
 * MyoLens cannot detect swapped or shifted electrodes, so this is the only protection against them.
 * The positions themselves are in lib/montage.ts. */

import { PLACEMENT } from "../lib/montage";
import { Icon } from "./Icon";
import { LegDrawing } from "./LegDrawing";

export function PlacementGuide({ open = false }: { open?: boolean }) {
  return (
    <details className="card" open={open}>
      <summary className="card__summary">
        <span className="tile-icon">
          <Icon name="electrode" />
        </span>
        Where to place the nine electrodes
        <Icon name="chevron" />
      </summary>
      <p>
        MyoLens cannot tell when two electrodes are swapped or in the wrong place. Check each
        channel&apos;s name against its muscle before you record, and use the same places every
        time.
      </p>
      <p className="muted">
        All nine go on the same leg. Shave if needed, clean the skin with alcohol, and line each
        electrode up with the muscle&apos;s fibres.
      </p>
      <div className="placement">
      <LegDrawing />
      <table className="table--wrap">
        <thead>
          <tr>
            <th>
              <span className="visually-hidden">Number in the drawing</span>
            </th>
            <th>Channel</th>
            <th>Position</th>
          </tr>
        </thead>
        <tbody>
          {PLACEMENT.map(({ channel, site, uncertain }, index) => (
            <tr key={channel}>
              <td>
                <span className={uncertain ? "site-number site-number--unsure" : "site-number"}>
                  {index + 1}
                </span>
              </td>
              <td>{channel}</td>
              <td>
                {site}
                {uncertain && <span className="muted"> {uncertain}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <p className="muted">
        The recordings that trained MyoLens followed the SENIAM recommendations, but their exact
        positions were not published. A dashed number marks the closest published match.
      </p>
    </details>
  );
}
