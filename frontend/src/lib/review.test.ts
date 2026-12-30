import { describe, expect, it } from "vitest";
import type { BoutOut } from "./api";
import { axisTicks, boutAt, closeCall, nextUnchecked, suggestedSplit, viewAround } from "./review";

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
    expect(axisTicks(0, 27000)).toEqual([0, 5, 10, 15, 20, 25]);
    expect(axisTicks(0, 600000)).toHaveLength(11);
    expect(axisTicks(92000, 113000)).toEqual([95, 100, 105, 110]);
  });
});

describe("viewAround", () => {
  it("stays inside the recording and never zooms in past the shortest view", () => {
    expect(viewAround(1000, 20000, 60000)).toEqual({ start: 0, end: 20000 });
    expect(viewAround(59000, 20000, 60000)).toEqual({ start: 40000, end: 60000 });
    expect(viewAround(30000, 100, 60000)).toEqual({ start: 27500, end: 32500 });
    expect(viewAround(1000, 5000, 3000)).toEqual({ start: 0, end: 3000 });
  });
});

describe("nextUnchecked", () => {
  it("goes down the list, then wraps round, and stops when all are done", () => {
    const list = [bout("a", 0, 8), { ...bout("b", 8, 16), checked: true }, bout("c", 16, 24)];
    expect(nextUnchecked(list, "a")?.id).toBe("c");
    expect(nextUnchecked(list, "c")?.id).toBe("a");
    expect(nextUnchecked([list[1]], "b")).toBeNull();
  });
});

describe("closeCall", () => {
  it("names what the model weighed up, even after a relabel", () => {
    const close = { ...bout("a", 0, 8), task: "DNS", flag_reasons: ["narrow_lead"], runner_up: "WAK" };
    expect(closeCall(close)).toEqual(["DNS", "WAK"]);
    expect(closeCall({ ...close, task: "WAK", original_task: "DNS" })).toEqual(["DNS", "WAK"]);
    expect(closeCall({ ...close, runner_up: null })).toBeNull();
  });
});
