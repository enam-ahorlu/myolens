/**
 * The nine channels, in the order of backend/app/domain/montage.py, and where each electrode goes.
 *
 * Positions are the SENIAM recommendations as quoted in the sources listed in docs/PLACEMENT.md.
 * Three of the nine have no exact published match, and say so.
 */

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

/** The column names a file must use, in order. */
export const CHANNELS = PLACEMENT.map(({ channel }) => `sEMG: ${channel}`);
