/** Where each electrode goes, shown before a calibration is uploaded.
 *
 * MyoLens cannot detect swapped or shifted electrodes, so this is the only protection against them.
 * Positions are the SENIAM recommendations as quoted in the sources listed in docs/PLACEMENT.md.
 * Three of the nine have no exact published match, and say so. */

import { Icon } from "./Icon";

export const PLACEMENT: { channel: string; site: string; uncertain?: string }[] = [
  {
    channel: "tensor fascia lata",
    site: "On the line from the front hip bone to the outer side of the knee, in the first sixth below the hip bone.",
  },
  {
    channel: "rectus femoris",
    site: "Halfway between the front hip bone and the top of the kneecap.",
  },
  {
    channel: "vastus medialis",
    site: "On the line from the front hip bone to the inner knee joint, 80% of the way down. Turn the electrode almost across that line.",
  },
  {
    channel: "semimembranosus",
    site: "Inner back of the thigh, halfway between the sitting bone and the inner side of the knee.",
    uncertain: "This is the published site for its neighbour, semitendinosus.",
  },
  {
    channel: "upper tibialis anterior",
    site: "One third of the way down the line from the top of the fibula to the inner ankle bone.",
    uncertain: "Published for the whole muscle, not for an upper electrode.",
  },
  {
    channel: "lower tibialis anterior",
    site: "Further down the same line, still over the muscle.",
    uncertain: "No published distance. Record how far below the upper electrode it is.",
  },
  {
    channel: "lateral gastrocnemius",
    site: "One third of the way down the line from the top of the fibula to the heel.",
  },
  {
    channel: "medial gastrocnemius",
    site: "On the fullest part of the inner calf.",
  },
  {
    channel: "soleus",
    site: "Two thirds of the way down the line from the inner side of the knee to the inner ankle bone.",
  },
];

export function PlacementGuide() {
  return (
    <details className="card">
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
      <table>
        <thead>
          <tr>
            <th>Channel</th>
            <th>Position</th>
          </tr>
        </thead>
        <tbody>
          {PLACEMENT.map(({ channel, site, uncertain }) => (
            <tr key={channel}>
              <td>{channel}</td>
              <td>
                {site}
                {uncertain && <span className="muted"> {uncertain}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">
        The recordings that trained MyoLens followed the SENIAM recommendations, but their exact
        positions were not published.
      </p>
    </details>
  );
}
