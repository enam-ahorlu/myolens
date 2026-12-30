import { expect, it } from "vitest";
import { formatDateTime, formatDuration } from "./format";

it("writes a date the same way in every region", () => {
  expect(formatDateTime("2026-12-30T08:36:20")).toBe("30 Dec 2026, 08:36");
});

it("writes a length in minutes and seconds", () => {
  expect(formatDuration(21.4)).toBe("21 s");
  expect(formatDuration(324)).toBe("5 min 24 s");
});
