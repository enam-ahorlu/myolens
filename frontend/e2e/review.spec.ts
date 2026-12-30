import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

const demo = (name: string) =>
  fileURLToPath(new URL(`../../backend/artifacts/demo/${name}`, import.meta.url));

async function signIn(page: Page) {
  const email = `clinician-${Date.now()}@example.test`;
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
  await page.locator("form button[type=submit]").click();
  await page.getByRole("link", { name: "E2E-1" }).click();
  await page.getByRole("link", { name: /^calibration/i }).click();
  await page.getByLabel("Calibration CSV").setInputFiles(demo("demo_Sub13_calibration.csv.gz"));
  await page.locator("form button[type=submit]").click();
  await expect(page.getByText("Calibrated", { exact: true })).toHaveCount(4);
  await page.getByRole("link", { name: /participant/i }).first().click();
  await page.getByRole("link", { name: /upload a session/i }).click();
}

test("a recording goes from upload to an exported report", async ({ page }) => {
  await signIn(page);
  await addCalibratedParticipant(page);

  await page.getByLabel("Session recording CSV").setInputFiles(demo("demo_Sub13_session.csv.gz"));
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await page.getByRole("button", { name: "Run segmentation" }).click();

  await expect(page.getByRole("list", { name: /segmentation timeline/i })).toBeVisible();
  await expect(page.getByRole("img", { name: /highest activity/i })).toHaveCount(9);
  const rows = page.locator("tr[aria-label^=Bout]");
  const before = await rows.count();
  expect(before).toBeGreaterThan(3);

  // Split a movement, relabel one half, and read the change back after a reload.
  await rows.first().getByLabel(/action for bout/i).selectOption("split");
  await rows.first().getByRole("button", { name: "Apply" }).click();
  await expect(rows).toHaveCount(before + 1);
  await rows.first().getByLabel(/action for bout/i).selectOption("relabel");
  await rows.first().getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("(corrected)")).toHaveCount(1);

  await page.getByRole("link", { name: /participant/i }).first().click();
  await page.locator("a[href*='/session/']").first().click();
  await expect(rows).toHaveCount(before + 1);
  await expect(page.getByText("(corrected)")).toHaveCount(1);

  await page.getByRole("checkbox", { name: /i checked every bout/i }).check();
  await page.getByRole("button", { name: "Approve segmentation" }).click();
  await expect(page.getByRole("heading", { name: "Results" })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF report" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
  await expect(page.getByLabel(/action for bout/i)).toHaveCount(0);
});

test("only the movements left ticked are labelled", async ({ page }) => {
  await signIn(page);
  await addCalibratedParticipant(page);

  await page.getByLabel("Session recording CSV").setInputFiles(demo("demo_Sub13_session.csv.gz"));
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await page.getByLabel("Sit to stand").uncheck();
  await page.getByRole("button", { name: "Run segmentation" }).click();

  const rows = page.locator("tr[aria-label^=Bout]");
  await expect(rows.first()).toBeVisible();
  await expect(rows.locator("td:first-child", { hasText: "STDUP" })).toHaveCount(0);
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
  await page.getByRole("button", { name: "Upload", exact: true }).click();

  await expect(page.getByRole("alert")).toContainText("1000 Hz");
  await expect(page.getByRole("button", { name: "Run segmentation" })).toHaveCount(0);
});
