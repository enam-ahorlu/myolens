/** Something is on its way: grey lines where it will appear, and words for a screen reader. */

export function Loading({ what, lines = 3 }: { what: string; lines?: number }) {
  return (
    <div className="loading" role="status">
      <span className="visually-hidden">Loading {what}…</span>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="loading__line" />
      ))}
    </div>
  );
}
