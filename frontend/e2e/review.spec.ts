import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

const demo = (name: string) =>
  fileURLToPath(new URL(`../../backend/artifacts/demo/${name}`, import.meta.url));

async function signIn(page: Page) {
  const email = `clinician-${crypto.randomUUID()}@example.test`;
  const password = "emulator-only";
  const created = await page.request.post(
    "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=emulator",
    { data: { email, password, returnSecureToken: true } },
  );
  expect(created.ok()).toBe(true);

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page.getByLabel("Code")).toBeVisible();
}

async function addCalibratedParticipant(page: Page) {
  await page.getByLabel("Code").fill("E2E-1");
  await page.getByLabel("Age band").selectOption("30_44");
  await page.getByLabel("Sex").selectOption("undisclosed");
  await page.getByLabel("Affected side").selectOption("none");
  await page.locator("form button[type=submit]").click();
  await page.getByRole("link", { name: "E2E-1", exact: true }).click();
  await page.getByRole("link", { name: /^calibration/i }).click();
  await page.getByLabel("Calibration CSV").setInputFiles(demo("demo_Sub13_calibration.csv.gz"));
  await page.locator("form button[type=submit]").click();
  await expect(page.getByText("Calibrated", { exact: true })).toHaveCount(4);
  await page.getByRole("link", { name: /participant e2e-1/i }).click();
  await page.getByRole("link", { name: /upload a session/i }).click();
}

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

test("a recording at the wrong sampling rate is refused with the reason", async ({ page }) => {
  await signIn(page);
  await addCalibratedParticipant(page);

  const header = [
    "tensor fascia lata",
    "rectus femoris",
    "vastus medialis",
    "semimembranosus",
    "upper tibialis anterior",
    "lower tibialis anterior",
    "lateral gastrocnemius",
    "medial gastrocnemius",
    "soleus",
  ].map((muscle) => `sEMG: ${muscle}`);
  const rows = Array.from({ length: 3000 }, (_, i) =>
    [i / 1000, ...header.map((_, c) => Math.sin(i * (c + 1)))].join(","),
  );
  await page.getByLabel("Session recording CSV").setInputFiles({
    name: "1000hz.csv",
    mimeType: "text/csv",
    buffer: Buffer.from([["Time", ...header].join(","), ...rows].join("\n")),
  });

  await expect(page.getByRole("alert")).toContainText("1000 Hz");
  await expect(page.getByRole("button", { name: "Upload", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Find the movements" })).toHaveCount(0);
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
