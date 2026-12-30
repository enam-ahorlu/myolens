import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addCalibratedParticipant, demo, signIn } from "./helpers";

/** WCAG 2.2 A and AA, which includes a 24 px minimum for controls. */
async function expectNoFaults(page: Page) {
  // A page that is still fading in has less contrast than it will have.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))));
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    violations.map((v) => `${page.url()} ${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`),
  ).toEqual([]);
}

test("no page has an accessibility fault that can be found automatically", async ({ page }) => {
  // Endless animations never finish, so the check above would wait for them.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/login");
  await expect(page.getByLabel("Email")).toBeVisible();
  await expectNoFaults(page);
  await page.goto("/help");
  await expect(page.getByRole("heading", { name: "Help" })).toBeVisible();
  await expectNoFaults(page);
  await page.goto("/model-card");
  await expect(page.getByRole("heading", { name: "Known failure modes" })).toBeVisible();
  await expectNoFaults(page);

  await signIn(page);
  await expectNoFaults(page);
  await addCalibratedParticipant(page);
  await expectNoFaults(page);
  await page.getByRole("link", { name: "Participant E2E-1" }).click();
  await expect(page.getByText("No recordings yet.")).toBeVisible();
  await expectNoFaults(page);
  await page.getByRole("link", { name: /^calibration/i }).click();
  await page.getByText("Where to place the nine electrodes").click();
  await expect(page.getByRole("button", { name: "Right leg" })).toBeVisible();
  await expectNoFaults(page);
  await page.getByRole("link", { name: "Next: upload a session" }).click();

  await page.getByLabel("Session recording CSV").setInputFiles(demo("demo_Sub13_session.csv.gz"));
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByRole("button", { name: "Find the movements" })).toBeVisible();
  await expectNoFaults(page);
  await page.getByRole("button", { name: "Find the movements" }).click();
  await expect(page.getByRole("img", { name: /highest activity/i })).toHaveCount(9);
  await expectNoFaults(page);
  await page.getByRole("button", { name: "Approve segmentation" }).click();
  await expectNoFaults(page);
  await page.getByRole("button", { name: "Approve and lock" }).click();
  await expect(page.getByRole("button", { name: "Download PDF report" })).toBeVisible();
  await page.getByText("What these numbers mean").click();
  await expectNoFaults(page);
});

test("an unknown address says so, and only administrators see the Admin link", async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole("link", { name: "Admin" })).toHaveCount(0);
  await page.goto("/nothing-here");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.getByRole("link", { name: "Go to participants" }).click();
  await expect(page.getByLabel("Code")).toBeVisible();
});
