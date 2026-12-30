import { expect, it } from "vitest";
import { formatDateTime } from "./format";

it("writes a date the same way in every region", () => {
  expect(formatDateTime("2026-12-30T08:36:20")).toBe("30 Dec 2026, 08:36");
});
