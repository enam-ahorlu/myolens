/** What MyoLens's own words mean. Shown beside the results and on the help page. */

export const GLOSSARY = {
  bout: {
    term: "Bout",
    meaning: "One stretch of a single movement, from where it starts to where the next one begins.",
  },
  window: {
    term: "Window",
    meaning:
      "A quarter-second slice of the recording. A new one starts every eighth of a second, and each gets its own label.",
  },
  confidence: {
    term: "Confidence",
    meaning:
      "How sure the model is of its own label. A high figure is not proof: it can be sure and wrong.",
  },
  flagged: {
    term: "Flagged",
    meaning: "The model was unsure here, or two movements were close. Look at these bouts first.",
  },
  percentCal: {
    term: "% of calibration peak (%CAL)",
    meaning:
      "How strong a muscle's signal is, as a share of that muscle's own peak in this person's calibration. Compare it within a session, not between sessions or people.",
  },
  duty: {
    term: "Time active (duty cycle)",
    meaning: "The share of windows in which the muscle was above 15% of its calibration peak.",
  },
  cci: {
    term: "Co-contraction (CCI)",
    meaning:
      "How evenly two opposing muscle groups work at the same moment, from 0 (only one side works) to 100 (both equally). Knee: front of the thigh against the back. Ankle: shin against calf. Windows where both rest are left out.",
  },
  correction: {
    term: "Correction rate",
    meaning: "The share of windows whose movement the reviewer changed.",
  },
} as const;

export type GlossaryKey = keyof typeof GLOSSARY;
