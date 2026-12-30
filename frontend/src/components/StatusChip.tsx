/**
 * A status chip.
 *
 * Status lives in a different visual register from the task colours: a small seal beside a word in
 * ink. It is never a block of colour.
 *
 * That is not a stylistic preference. Seven mutually separable saturated colours do not exist
 * within the dichromatic gamut -- every candidate stair-ascent colour that cleared the other
 * three task fills collided with the verified-green or the advisory-amber. Moving status into a
 * lower-chroma, always-labelled register removes the collision by construction instead of by
 * tuning hexes. See docs/DESIGN_TOKENS.md.
 *
 * The consequence for this component: `label` is required and there is no icon-only variant.
 * Colour never carries the meaning alone.
 */

export type StatusTone = "waiting" | "refusal" | "advisory" | "verified" | "excluded";

const TONE_WORD: Record<StatusTone, string> = {
  waiting: "Waiting",
  refusal: "Refused",
  advisory: "Advisory",
  verified: "Verified",
  excluded: "Excluded",
};

/** Each state is a different shape, so they stay apart without colour. The stylesheet colours them. */
const SEAL: Record<StatusTone, React.ReactNode> = {
  verified: (
    <>
      <circle className="seal__ground" cx="10" cy="10" r="9" />
      <path className="seal__line" d="m6.2 10.3 2.7 2.7 5-5.6" />
    </>
  ),
  waiting: (
    <>
      <circle className="seal__line" cx="10" cy="10" r="8.1" />
      <path className="seal__ground" d="M10 4.9a5.1 5.1 0 0 1 0 10.2Z" />
    </>
  ),
  advisory: (
    <>
      <path className="seal__line" d="M10 1.6 18.4 10 10 18.4 1.6 10Z" />
      <path className="seal__line" d="M10 6.4v4.2M10 13.4v.1" />
    </>
  ),
  refusal: (
    <>
      <circle className="seal__ground" cx="10" cy="10" r="9" />
      <path className="seal__line" d="m7 7 6 6M13 7l-6 6" />
    </>
  ),
  excluded: (
    <>
      <circle className="seal__line" cx="10" cy="10" r="8.1" />
      <path className="seal__line" d="M6.6 10h6.8" />
    </>
  ),
};

export function StatusChip({ tone, label }: { tone: StatusTone; label?: string }) {
  const text = label ?? TONE_WORD[tone];
  return (
    <span className={`chip chip--${tone}`} data-tone={tone}>
      <svg className="seal" width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
        {SEAL[tone]}
      </svg>
      <span className="chip__label">{text}</span>
    </span>
  );
}
