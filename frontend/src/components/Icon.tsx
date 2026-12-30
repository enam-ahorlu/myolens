/** One line-drawn icon set, on a 24-unit grid. Decorative only: the word beside it does the telling. */

const PATHS = {
  people:
    "M16 20v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V20M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M21 20v-1.5a4 4 0 0 0-3-3.9M15.5 4.2a3.5 3.5 0 0 1 0 6.6",
  person: "M19 20v-1a5 5 0 0 0-5-5h-4a5 5 0 0 0-5 5v1M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
  addPerson:
    "M15 20v-1.5a4 4 0 0 0-4-4H6.5a4 4 0 0 0-4 4V20M8.8 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M19 8v6M16 11h6",
  upload: "M4 16v3a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-3M12 15.5V4M7.5 8.5 12 4l4.5 4.5",
  download: "M4 16v3a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-3M12 4v11.5M7.5 11l4.5 4.5 4.5-4.5",
  file: "M14 3H7a1.5 1.5 0 0 0-1.5 1.5v15A1.5 1.5 0 0 0 7 21h10a1.5 1.5 0 0 0 1.5-1.5V7.5L14 3M14 3v4.5h4.5M8.5 13h1.5l1.5-2.5 1.5 5 1.5-2.5h1",
  dial: "M4.2 17.5a9 9 0 1 1 15.6 0M12 13.5l3.8-4.3M12 15a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3",
  wave: "M2.5 12h3.6l2-6 3.4 13 3.2-10 1.6 3h5.2",
  electrode: "M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7",
  chart: "M4 4v16h16M8.5 16v-4M13 16V8M17.5 16v-6",
  shield: "M12 3 5 5.8v5.4c0 4.3 2.9 7.7 7 9.3 4.1-1.6 7-5 7-9.3V5.8L12 3M9 11.8l2.1 2.1 4-4.2",
  layers: "m12 3.5 8.5 4.5-8.5 4.5L3.5 8 12 3.5M3.5 12.2 12 16.7l8.5-4.5M3.5 16.2l8.5 4.5 8.5-4.5",
  alert: "M12 4 2.8 19.5h18.4L12 4M12 10v4.5M12 17v.1",
  info: "M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17M12 11v5M12 8v.1",
  check: "m5 12.5 4.5 4.5L19 7.5",
  chevron: "m9 5.5 6.5 6.5L9 18.5",
  back: "M19 12H5M11 6l-6 6 6 6",
  edit: "M4 20h4L19 9l-4-4L4 16v4M13 7l4 4",
  bin: "M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.9 12.5h9.2L17.5 7M10 11v5M14 11v5",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/** The MyoLens mark: a muscle signal seen through a lens. */
export function Mark({ size = 32 }: { size?: number }) {
  return (
    <svg
      className="mark"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="14" cy="14" r="11" strokeWidth="2.4" />
      <path d="m22.4 22.4 6.4 6.4" strokeWidth="3.4" />
      <path d="M6.5 14.5h3l2-5.5 3.4 10.5 2.6-7.5 1.2 2.5h2.8" strokeWidth="1.9" />
    </svg>
  );
}
