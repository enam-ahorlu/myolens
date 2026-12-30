// @vitest-environment node
import { describe, expect, it } from "vitest";
import { checkRecording } from "./checkRecording";
import { CHANNELS } from "./montage";

function csv(columns: string[], hz = 1920, rows = 1500, from = 0): string {
  const body = Array.from({ length: rows }, (_, i) =>
    columns.map((c) => (c === "Time" ? (from + i / hz).toFixed(6) : c === "label" ? "WAK" : "0.01")).join(","),
  );
  return [columns.join(","), ...body, ""].join("\n");
}
const file = (text: string, name = "a.csv") => new File([text], name);
const SESSION = ["Time", ...CHANNELS];

describe("checkRecording", () => {
  it("passes a good session and a good calibration", async () => {
    expect(await checkRecording(file(csv(SESSION)), "session")).toEqual([]);
    expect(await checkRecording(file(csv([...SESSION, "label"])), "calibration")).toEqual([]);
  });

  it("passes a file without a Time column, as the server does", async () => {
    expect(await checkRecording(file(csv(CHANNELS)), "session")).toEqual([]);
  });

  it("accepts a byte order mark, quoted names and Windows line ends", async () => {
    const text = `\uFEFF${csv(SESSION.map((c) => `"${c}"`)).replaceAll("\n", "\r\n")}`;
    expect(await checkRecording(file(text), "session")).toEqual([]);
  });

  it("accepts times rounded to the millisecond", async () => {
    const rows = Array.from({ length: 1500 }, (_, i) =>
      [(i / 1920).toFixed(3), ...CHANNELS.map(() => "0")].join(","),
    );
    const text = [SESSION.join(","), ...rows, ""].join("\n");
    expect(await checkRecording(file(text), "session")).toEqual([]);
  });

  it("names missing and unknown columns", async () => {
    const wrong = SESSION.map((c) => (c === "sEMG: soleus" ? "sEMG: gluteus" : c));
    const problems = await checkRecording(file(csv(wrong)), "session");
    expect(problems.join(" ")).toMatch(/missing columns: sEMG: soleus\..*know: sEMG: gluteus/i);
  });

  it("refuses columns in another order", async () => {
    const problems = await checkRecording(file(csv([...SESSION].reverse())), "session");
    expect(problems[0]).toMatch(/in this order/);
  });

  it("tells a calibration file and a session file apart", async () => {
    const calibration = file(csv([...SESSION, "label"]));
    expect((await checkRecording(calibration, "session"))[0]).toMatch(/calibration recording/);
    expect((await checkRecording(file(csv(SESSION)), "calibration"))[0]).toMatch(/no label column/);
  });

  it("refuses another sampling rate and says which", async () => {
    expect((await checkRecording(file(csv(SESSION, 2000)), "session"))[0]).toMatch(/2000 Hz/);
  });

  it("refuses more than ten minutes", async () => {
    const text = csv(SESSION) + csv(SESSION, 1920, 1000, 700).split("\n").slice(1).join("\n");
    expect((await checkRecording(file(text), "session"))[0]).toMatch(/11\.7 minutes/);
  });

  it("refuses an empty file and a workbook", async () => {
    expect((await checkRecording(file(""), "session"))[0]).toMatch(/empty/);
    expect((await checkRecording(file("PK\u0003\u0004 "), "session"))[0]).toMatch(/Excel/);
  });

  it("leaves a file it cannot unpack to the server", async () => {
    const broken = new File([new Uint8Array([0x1f, 0x8b, 1, 2, 3])], "a.csv.gz");
    expect(await checkRecording(broken, "session")).toEqual([]);
  });

  it("looks inside a compressed file", async () => {
    const packed = file(csv(SESSION, 1000)).stream().pipeThrough(new CompressionStream("gzip"));
    const gz = new File([await new Response(packed).blob()], "a.csv.gz");
    expect((await checkRecording(gz, "session"))[0]).toMatch(/1000 Hz/);
  });
});
