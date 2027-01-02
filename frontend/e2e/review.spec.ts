import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, test } from "@playwright/test";
import { addCalibratedParticipant, addParticipant, demo, signIn } from "./helpers";

test("a recording goes from upload to an exported report", async ({ page }) => {
  await signIn(page);
  await addCalibratedParticipant(page);

  await page.getByLabel("Session recording CSV").setInputFiles(demo("demo_Sub13_session.csv.gz"));
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await page.getByRole("button", { name: "Find the movements" }).click();

  await expect(page.getByRole("list", { name: /segmentation timeline/i })).toBeVisible();
  await expect(page.getByRole("img", { name: /highest activity/i })).toHaveCount(9);
  const rows = page.locator("tr[data-bout]");
  const before = await rows.count();
  expect(before).toBeGreaterThan(3);

  // Split a movement, take it back, split again, relabel one half.
  const panel = page.getByRole("region", { name: "Selected bout" });
  await panel.getByRole("button", { name: "Split", exact: true }).click();
  await expect(rows).toHaveCount(before + 1);
  await panel.getByRole("button", { name: /^undo split/i }).click();
  await expect(rows).toHaveCount(before);
  await panel.getByRole("button", { name: "Split", exact: true }).click();
  await expect(rows).toHaveCount(before + 1);
  await panel.locator(".segmented button[aria-pressed=false]").first().click();
  await expect(rows.getByText("Corrected")).toHaveCount(1);

  // Read the changes back after a reload. Undo still works there.
  await page.getByRole("link", { name: /participant e2e-1/i }).click();
  await page.locator("a[href*='/session/']").first().click();
  await expect(rows).toHaveCount(before + 1);
  await expect(rows.getByText("Corrected")).toHaveCount(1);
  await expect(panel.getByRole("button", { name: /^undo relabel/i })).toBeVisible();

  // Work through the rest by keyboard alone, then approve.
  const statement = page.getByRole("checkbox", { name: /i checked every bout/i });
  await expect(statement).toBeDisabled();
  await rows.first().getByRole("button").focus();
  for (let i = 0; i <= before; i += 1) await page.keyboard.press("c");
  await expect(page.getByText(`${before + 1} of ${before + 1} checked`)).toBeVisible();
  await statement.check();
  await page.getByRole("button", { name: "Approve segmentation" }).click();
  await page.getByRole("button", { name: "Approve and lock" }).click();
  await expect(page.getByRole("heading", { name: "Results" })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF report" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
  await expect(panel.getByRole("button", { name: "Split", exact: true })).toHaveCount(0);
});

test("only the movements left ticked are labelled", async ({ page }) => {
  await signIn(page);
  await addCalibratedParticipant(page);

  await page.getByLabel("Session recording CSV").setInputFiles(demo("demo_Sub13_session.csv.gz"));
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await page.getByLabel("Sit to stand").uncheck();
  await page.getByRole("button", { name: "Find the movements" }).click();

  const rows = page.locator("tr[data-bout]");
  await expect(rows.first()).toBeVisible();
  await expect(rows.locator("td:first-child", { hasText: "Sit to stand" })).toHaveCount(0);
});

/** The demo session as another system would export it: volts, its own names and order, notes on top. */
function exported(hz: number) {
  const [head, ...rows] = gunzipSync(readFileSync(demo("demo_Sub13_session.csv.gz")))
    .toString()
    .trim()
    .split("\n");
  const order = [9, 1, 8, 2, 7, 3, 6, 4, 5];
  const lines = rows.map((row, i) => {
    const cells = row.split(",");
    return [i / hz, ...order.map((c) => Number(cells[c]) / 1000)].join(",");
  });
  return {
    muscles: head.split(",").slice(1).map((name) => name.trim().replace(/^sEMG: /, "")),
    column: (muscle: number) => String(1 + order.indexOf(muscle + 1)),
    file: {
      name: "export.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        ["Label: recorded today", ["X[s]", ...order.map((_, i) => `EMG ${i + 1}`)].join(","), ...lines].join("\n"),
      ),
    },
  };
}

test("an export in another layout is read once its columns are described", async ({ page }) => {
  await signIn(page);
  await addCalibratedParticipant(page);
  const { file, muscles, column } = exported(2000);
  await page.getByLabel("Session recording CSV").setInputFiles(file);

  const upload = page.getByRole("button", { name: "Upload", exact: true });
  await expect(page.getByText("Choose a column for each muscle (9 to go).")).toBeVisible();
  await expect(upload).toBeDisabled();
  for (const [i, muscle] of muscles.entries()) {
    await page.getByLabel(new RegExp(`^${muscle}$`, "i")).selectOption(column(i));
  }
  await expect(upload).toBeDisabled();
  await page.getByLabel("Signals are in").selectOption("V");
  await expect(page.getByText("2000 samples a second, which MyoLens converts to 1920.")).toBeVisible();
  await upload.click();
  await expect(page.getByText(/converted from your equipment/i)).toBeVisible();
  await page.getByRole("button", { name: "Find the movements" }).click();
  await expect(page.getByRole("img", { name: /highest activity/i })).toHaveCount(9);

  // The next file with these columns needs no answers.
  await page.getByRole("link", { name: /participant e2e-1/i }).click();
  await page.getByRole("link", { name: /upload a session/i }).click();
  await page.getByLabel("Session recording CSV").setInputFiles(file);
  await expect(page.getByText(/your answers for the last file/i)).toBeVisible();
  await expect(upload).toBeEnabled();
});

test("several files are labelled in one go, and their data comes out as a table", async ({ page }) => {
  await signIn(page);
  await addCalibratedParticipant(page);
  const buffer = readFileSync(demo("demo_Sub13_session.csv.gz"));
  const file = (name: string, content = buffer) => ({ name, mimeType: "application/gzip", buffer: content });
  await page
    .getByLabel("Session recording CSV")
    .setInputFiles([file("walk 1.csv.gz"), file("notes.csv", Buffer.from("hello\n")), file("walk 2.csv.gz")]);
  await page.getByLabel(/keep the file names/i).check();
  const files = page.getByRole("list", { name: "Files" });
  await expect(files.getByText(/cannot be used/i)).toHaveCount(1);
  await page.getByRole("button", { name: "Upload and label 2 files" }).click();
  await expect(files.getByText(/ready to review/i)).toHaveCount(2);

  await files.getByRole("link", { name: "walk 1.csv.gz" }).click();
  await page.getByRole("button", { name: "Approve segmentation" }).click();
  await page.getByRole("button", { name: "Approve and lock" }).click();
  await expect(page.getByRole("button", { name: "Download PDF report" })).toBeVisible();

  await page.getByRole("link", { name: /participant e2e-1/i }).click();
  await expect(page.getByText("walk-2")).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Results (CSV)" }).click(),
  ]);
  const rows = readFileSync(await download.path(), "utf8").trimEnd().split("\r\n");
  expect(rows[0]).toContain("vastus_medialis_mean_pct");
  expect(rows.length).toBeGreaterThan(1);
  expect(rows.slice(1).every((row) => row.startsWith("E2E-1,walk-1,"))).toBe(true);
});

test("a recording can be labelled without a calibration", async ({ page }) => {
  await signIn(page);
  await addParticipant(page);
  await page.getByRole("link", { name: /upload a session/i }).click();
  await expect(page.getByText(/you can go on without one/i)).toBeVisible();
  await page.getByLabel("Session recording CSV").setInputFiles(demo("demo_Sub13_session.csv.gz"));
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await page.getByRole("button", { name: "Find the movements" }).click();
  await expect(page.getByText(/labelled without a calibration/i)).toBeVisible();
  await expect(page.getByRole("img", { name: /% of own peak/i })).toHaveCount(9);
  await page.getByRole("button", { name: "Approve segmentation" }).click();
  await page.getByRole("button", { name: "Approve and lock" }).click();
  await expect(page.getByRole("button", { name: "Mean strength (% of own peak)" })).toBeVisible();
});

test("a rate MyoLens cannot use is refused before the upload", async ({ page }) => {
  await signIn(page);
  await addCalibratedParticipant(page);
  const { file, muscles, column } = exported(1000);
  await page.getByLabel("Session recording CSV").setInputFiles(file);
  for (const [i, muscle] of muscles.entries()) {
    await page.getByLabel(new RegExp(`^${muscle}$`, "i")).selectOption(column(i));
  }
  await expect(page.getByText(/1000 samples a second\. MyoLens takes 1500 to 4000/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Upload", exact: true })).toBeDisabled();
});

test("a phone shows every page without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const fits = async () =>
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBe(0);

  await page.goto("/login");
  await fits();
  await signIn(page);
  await fits();
  await addCalibratedParticipant(page);
  await fits();
  await page.getByLabel("Session recording CSV").setInputFiles(demo("demo_Sub13_session.csv.gz"));
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await page.getByRole("button", { name: "Find the movements" }).click();
  await expect(page.getByRole("img", { name: /highest activity/i })).toHaveCount(9);
  await fits();
  await page.getByRole("link", { name: /participant e2e-1/i }).click();
  await expect(page.getByRole("heading", { name: "Recordings" })).toBeVisible();
  await fits();
  await page.locator("a[href*='/session/']").first().click();
  await page.getByRole("button", { name: "Approve segmentation" }).click();
  await page.getByRole("button", { name: "Approve and lock" }).click();
  await expect(page.getByRole("button", { name: "Download PDF report" })).toBeVisible();
  await fits();
});

test("a new account can practise with the example recording", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Help" }).first().click();
  await page.getByRole("button", { name: "Practise with an example" }).click();
  await page.getByRole("link", { name: /^calibration/i }).click();
  await page.getByRole("button", { name: "Use the example recording" }).click();
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await page.getByRole("link", { name: "Next: upload a session" }).click();
  await page.getByRole("button", { name: "Use the example recording" }).click();
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await page.getByRole("button", { name: "Find the movements" }).click();
  await expect(page.getByRole("img", { name: /highest activity/i })).toHaveCount(9);
});
