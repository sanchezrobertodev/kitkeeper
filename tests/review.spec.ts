import { expect, test, type Page } from "@playwright/test";

async function openReview(page: Page) {
  await page.goto("/?case=bulk-review");
  await expect(page.getByText("Checked just now")).toBeAttached();
  await page.getByRole("button", { name: "Review 34 updates" }).click();
  const dialog = page.getByRole("dialog");
  const all = dialog.getByRole("checkbox", { name: "Select all", exact: true });
  const row = (name: string) => dialog.getByRole("checkbox", { name: "Update " + name, exact: true });
  await expect(dialog.getByRole("button", { name: "Update 7 of 34" })).toBeEnabled();
  await expect(dialog.getByText("Not checked 24")).toBeVisible();
  await expect(dialog.getByText("Failed 1")).toBeVisible();
  await expect(dialog.getByText("Unverified 2")).toBeVisible();
  return { dialog, all, row };
}

async function capture(page: Page, name: string) {
  if (process.env.KITKEEPER_EVIDENCE)
    await page.screenshot({ path: process.env.KITKEEPER_EVIDENCE + "/" + name + ".png", animations: "disabled" });
}

test("Bulk selection stays visible, works from the keyboard and still requires a preview", async ({ page }) => {
  const { dialog, all, row } = await openReview(page);
  await expect(all).toHaveJSProperty("indeterminate", true);
  await capture(page, "review-34");
  await all.click();
  await expect(dialog.getByRole("button", { name: "Update all 34" })).toBeEnabled();
  await expect(dialog.getByText(/without verification: 27/)).toBeVisible();
  await all.click();
  await expect(dialog.getByRole("button", { name: "Update 0 of 34" })).toBeDisabled();
  await row("skill-34").focus();
  await expect(row("skill-34")).toBeInViewport();
  await expect(all).toBeInViewport();
  await page.keyboard.press("Control+a");
  await expect(all).toBeChecked();
  await dialog.getByText("Select unflagged").click();
  await expect(row("changelog")).not.toBeChecked();
  await expect(row("editor")).toBeChecked();
  await dialog.getByText("Clear selection").click();
  await expect(dialog.locator("input:checked")).toHaveCount(0);
  await page.keyboard.press("Meta+a");
  await expect(row("skill-34")).toBeChecked();
  await capture(page, "review-all");
  await dialog.getByRole("button", { name: "Update all 34" }).click();
  await expect(dialog.getByRole("heading", { name: "Review changes" })).toBeFocused();
  await expect(dialog.getByRole("listitem").filter({ hasText: "skill-34" })).toBeVisible();
  await expect(dialog.getByText(/without verification: 27/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Apply 34 updates" })).toBeEnabled();
  await capture(page, "review-final");
  await dialog.getByText("Cancel").click();
  expect(await page.evaluate(() => (window as Window & { fixtureRequests: unknown[] }).fixtureRequests)).toEqual([]);
});

test("Back restores the exact review and a new preview applies only the revised choices", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 });
  const { dialog, all, row } = await openReview(page);
  await dialog.getByText("Look up changes").first().click();
  await expect(dialog.getByText("Flagged 1")).toBeVisible();
  await all.click();
  await row("editor").uncheck();
  await dialog.getByRole("button", { name: "Update 33 of 34" }).click();
  await expect(dialog.getByRole("heading", { name: "Review changes" })).toBeFocused();
  const listed = dialog.getByRole("listitem");
  await expect(listed).toHaveCount(33);
  for (const [item, label] of [["notes", "Flagged"], ["branch-audit", "Failed"], ["docs", "Unverified"], ["release", "Not checked"]]) {
    await expect(listed.filter({ hasText: item })).toContainText(label);
  }
  await expect(dialog.getByText(/without verification: 27/)).toBeVisible();
  await listed.filter({ hasText: "notes" }).scrollIntoViewIfNeeded();
  await capture(page, "review-warning");
  await dialog.getByRole("button", { name: "Back" }).click();
  await expect(dialog.getByRole("heading")).toBeFocused();
  await expect(row("editor")).not.toBeChecked();
  await expect(row("notes")).toBeChecked();
  await expect(dialog.getByText("Flagged 1")).toBeVisible();
  await expect(dialog.getByText("Try again")).toBeVisible();
  await dialog.getByText("Clear selection").click();
  await row("editor").check();
  await dialog.getByRole("button", { name: "Update 1 of 34" }).click();
  await expect(listed).toHaveCount(1);
  await expect(dialog.getByRole("status")).not.toContainText("without verification");
  await dialog.getByRole("button", { name: "Apply 1 update" }).click();
  expect(await page.evaluate(() => (window as Window & { fixtureRequests: {itemId:string}[] }).fixtureRequests.map(r => r.itemId))).toEqual(["editor"]);
});

test("Retry and individual lookup keep shortcuts inside the review", async ({ page }) => {
  const { dialog, all } = await openReview(page);
  await dialog.getByText("Try again").click();
  await expect(dialog.locator("li:focus")).toContainText("branch-audit");
  await dialog.getByText("Look up changes").first().click();
  await expect(dialog.locator("li:focus")).toContainText("notes");
  await expect(dialog.getByText("Flagged 1")).toBeVisible();
  await page.keyboard.press("Control+a");
  await expect(all).toBeChecked();
  await page.keyboard.press("Control+j");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tabpanel")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review 34 updates" })).toBeFocused();
});

test("On-demand checks respect exclusions and ask again for a new flag", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 });
  const { dialog, all, row } = await openReview(page);
  await all.click();
  await row("skill-34").uncheck();
  await dialog.getByText("Check remaining (24)").click();
  await expect(dialog.getByText("Checking 4")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^Update / })).toBeDisabled();
  await capture(page, "review-checking");
  await expect(dialog.getByText("Stop", { exact: true })).toHaveCount(0);
  await expect(all).toBeFocused();
  await expect(dialog.getByText("Look up changes")).toHaveCount(0);
  await expect(dialog.getByText("Flagged 1")).toBeVisible();
  await expect(row("notes")).not.toBeChecked();
  await expect(row("skill-34")).not.toBeChecked();
  await expect(row("release")).toBeChecked();
  await expect(dialog.getByRole("button", { name: "Update 32 of 34" })).toBeEnabled();
  await dialog.getByText("Select unflagged").click();
  await expect(dialog.getByRole("button", { name: "Update 30 of 34" })).toBeEnabled();
  await expect(row("notes")).not.toBeChecked();
  await expect(row("branch-audit")).not.toBeChecked();
  await capture(page, "review-complete");
});

test("Stop leaves outstanding rows unchecked and clearing survives late results", async ({ page }) => {
  const { dialog } = await openReview(page);
  await dialog.getByText("Check remaining (24)").click();
  await dialog.getByRole("button", { name: "Stop", exact: true }).click();
  await dialog.getByText("Clear selection").click();
  await expect(dialog.getByText(/^Checking \d/)).toHaveCount(0);
  await expect(dialog.getByText("Check remaining (20)")).toBeVisible();
  await expect(dialog.locator("input:checked")).toHaveCount(0);
  await dialog.getByText("Check remaining (20)").click();
  await expect(dialog.getByText("Look up changes")).toHaveCount(0);
  await expect(dialog.getByText("Stop", { exact: true })).toHaveCount(0);
  await expect(dialog.locator("input:checked")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});
