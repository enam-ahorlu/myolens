import { fileURLToPath } from "node:url";
import { expect, type Page } from "@playwright/test";

export const demo = (name: string) =>
  fileURLToPath(new URL(`../../backend/artifacts/demo/${name}`, import.meta.url));

export async function signIn(page: Page) {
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

export async function addParticipant(page: Page) {
  await page.getByLabel("Code").fill("E2E-1");
  await page.getByLabel("Age band").selectOption("30_44");
  await page.getByLabel("Sex").selectOption("undisclosed");
  await page.getByLabel("Affected side").selectOption("none");
  await page.locator("form button[type=submit]").click();
  await page.getByRole("link", { name: "E2E-1", exact: true }).click();
}

export async function addCalibratedParticipant(page: Page) {
  await addParticipant(page);
  await page.getByRole("link", { name: /^calibration/i }).click();
  await page.getByLabel("Calibration CSV").setInputFiles(demo("demo_Sub13_calibration.csv.gz"));
  await page.locator("form button[type=submit]").click();
  await expect(page.getByText("Calibrated", { exact: true })).toHaveCount(4);
  await expect(page.getByText(/names \d+% of this calibration correctly/)).toBeVisible();
  await page.getByRole("link", { name: /participant e2e-1/i }).click();
  await page.getByRole("link", { name: /upload a session/i }).click();
}
