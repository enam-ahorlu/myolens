import { beforeEach, describe as group, expect, it } from "vitest";
import {
  describe,
  findLayout,
  keepAnswers,
  rateOf,
  startingAnswers,
  type Answers,
  type Layout,
} from "./importLayout";

function table(sep = ",", decimal = ".", hz = 2000): string {
  const say = (n: number) => n.toFixed(6).replace(".", decimal);
  const rows = Array.from({ length: 50 }, (_, i) =>
    [say(i / hz), ...Array.from({ length: 10 }, (_, c) => say(c / 10)), "WAK"].join(sep),
  );
  const names = ["X[s]", ...Array.from({ length: 10 }, (_, c) => `EMG${c}`), "move"];
  return ["Made by: X", "", names.join(sep), ...rows, ""].join("\r\n");
}
const layout = (text = table()) => findLayout(text) as Layout;
const ANSWERS: Answers = {
  muscles: [9, 1, 2, 3, 4, 5, 6, 7, 8],
  time: 0,
  time_unit: "s",
  rate_hz: "",
  unit: "mV",
  label: 11,
};

beforeEach(() => localStorage.clear());

group("findLayout", () => {
  it.each([
    [",", "."],
    [";", ","],
    [";", "."],
    ["\t", "."],
    ["\t", ","],
  ])("finds the table written with %j and %j, under its notes", (sep, decimal) => {
    const found = layout(table(sep, decimal));
    expect([found.skip_lines, found.delimiter, found.decimal]).toEqual([2, sep, decimal]);
    expect(found.columns).toHaveLength(12);
    expect(rateOf(found, 0, "s")).toBeCloseTo(2000, 0);
  });

  it("keeps a separator inside a quoted heading", () => {
    expect(layout(table().replace("EMG3", '"EMG3, left"')).columns[4].name).toBe("EMG3, left");
  });

  it("finds nothing in prose, or in numbers without headings", () => {
    expect(findLayout("one\ntwo\nthree\nfour\nfive\n")).toBeNull();
    expect(findLayout(`${Array(6).fill("1,2,3,4,5,6,7,8,9,10").join("\n")}\n`)).toBeNull();
  });
});

group("describe", () => {
  it("gives the format once everything is answered", () => {
    const result = describe(layout(), "session", ANSWERS);
    expect(result).toMatchObject({ format: { skip_lines: 2, unit: "mV", rate_hz: null, label: null } });
    expect("format" in result && result.format.muscles[0]).toEqual({ index: 9, name: "EMG8" });
    expect(describe(layout(), "calibration", ANSWERS)).toMatchObject({
      format: { label: { index: 11, name: "move" } },
    });
  });

  it.each<[Partial<Answers>, RegExp]>([
    [{ muscles: ["", 1, 2, 3, 4, 5, 6, 7, 8] }, /1 to go/],
    [{ muscles: [1, 1, 2, 3, 4, 5, 6, 7, 8] }, /chosen twice/],
    [{ time: 9 }, /chosen twice/],
    [{ time: 10 }, /does not hold times/],
    [{ time_unit: "ms" }, /samples a second/],
    [{ time: "none" }, /Give the samples/],
    [{ time: "none", rate_hz: "1000" }, /1500 to 4000/],
    [{ unit: "" }, /which unit/],
  ])("names what is missing: %j", (change, says) => {
    const result = describe(layout(), "session", { ...ANSWERS, ...change });
    expect("missing" in result ? result.missing : "").toMatch(says);
  });
});

group("startingAnswers", () => {
  it("chooses the time but never a muscle or the unit", () => {
    const { answers, kept } = startingAnswers(layout(), "session");
    expect(answers.time).toBe(0);
    expect(answers.muscles.every((m) => m === "")).toBe(true);
    expect([answers.unit, kept]).toEqual(["", false]);
  });

  it("remembers the answers for the same columns only", () => {
    keepAnswers(layout(), "session", ANSWERS);
    expect(startingAnswers(layout(), "session")).toEqual({ answers: ANSWERS, kept: true });
    expect(startingAnswers(layout(table().replace("EMG3", "VL")), "session").kept).toBe(false);
    expect(startingAnswers(layout(), "calibration").kept).toBe(false);
  });
});
