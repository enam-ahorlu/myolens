import { describe, expect, it } from "vitest";
import type { BoutOut } from "./api";
import { axisTicks, boutAt, suggestedSplit } from "./review";

const bout = (id: string, start: number, end: number) =>
  ({
    id,
    start_window: start,
    end_window: end,
    start_ms: start * 125,
    end_ms: end * 125 + 125,
  }) as BoutOut;

describe("boutAt", () => {
  const bouts = [bout("b", 8, 20), bout("a", 0, 8)];
  it("gives the later bout where two overlap", () => {
    expect(boutAt(bouts, 1050)?.id).toBe("b");
    expect(boutAt(bouts, 900)?.id).toBe("a");
  });
  it("gives nothing outside every bout", () => {
    expect(boutAt(bouts, 9000)).toBeNull();
  });
});

describe("suggestedSplit", () => {
  it("uses the picked time inside the bout, and the middle otherwise", () => {
    expect(suggestedSplit(bout("a", 0, 8), 260)).toBe(0.25);
    expect(suggestedSplit(bout("a", 0, 8), 5000)).toBe(0.5);
    expect(suggestedSplit(bout("a", 0, 8), null)).toBe(0.5);
  });
  it("leaves both halves non-empty at the very edge", () => {
    expect(suggestedSplit(bout("a", 0, 8), 0)).toBe(0.125);
  });
});

describe("axisTicks", () => {
  it("covers short and ten-minute recordings with a readable number of marks", () => {
    expect(axisTicks(27000)).toEqual([0, 5, 10, 15, 20, 25]);
    expect(axisTicks(600000)).toHaveLength(11);
  });
});
