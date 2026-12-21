import { expect, test, type Page } from "@playwright/test";

const capture = async (page: Page, name: string) => {
  if (process.env.KITKEEPER_EVIDENCE)
    await page.screenshot({ path: process.env.KITKEEPER_EVIDENCE + "/" + name + ".png", animations: "disabled" });
};
const actions = (page: Page) => page.evaluate(() => (window as Window & { fixtureRequests: { action: string }[] }).fixtureRequests);

test("Preview, cancel, apply and undo a Codex preference", async ({ page }) => {
  await page.goto("/?case=codex-only");
  await page.getByRole("grid").getByText("docs", { exact: true }).click();
  const dialog = page.getByRole("dialog");
  await page.getByText("Disable in Codex").click();
  await expect(dialog.getByText("~/.agents/skills/docs/SKILL.md")).toBeVisible();
  await expect(dialog.getByText(/Restart Codex/)).toBeVisible();
  await capture(page, "toggle-preview");
  await page.keyboard.press("Enter");
  await dialog.getByText("Cancel").click();
  expect(await actions(page)).toEqual([]);
  await page.getByText("Disable in Codex").click();
  await dialog.getByText("Apply changes").click();
  await expect(page.getByText("Enable in Codex")).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(dialog.getByText(/Restore the previous/)).toBeVisible();
  await dialog.getByText("Apply changes").click();
  await expect(page.getByText("Disable in Codex")).toBeVisible();
  expect((await actions(page)).map((r) => r.action)).toEqual(["disable", "enable"]);
});

test("Discover previews the full standalone skill before creating a folder", async ({ page }) => {
  await page.goto("/?case=agents");
  await expect(page.getByText("Checked just now")).toBeVisible();
  await page.getByText("Discover", { exact: true }).first().click();
  await page.getByRole("button", { name: "Skill from GitHub" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("GitHub").fill("https://github.com/example/tools");
  await dialog.getByText("Inspect", { exact: true }).click();
  await expect(dialog.getByText(/Summarize the changes/)).toBeVisible();
  await capture(page, "inspect");
  await dialog.getByText("Review changes").click();
  await expect(dialog.getByText("~/.claude/skills/release-notes")).toBeVisible();
  expect(await actions(page)).toEqual([]);
  await dialog.getByText("Apply changes").click();
  await page.getByText("Library", { exact: true }).first().click();
  await page.getByRole("searchbox").fill("release-notes");
  await expect(page.getByRole("grid").getByText("release-notes", { exact: true })).toBeVisible();
});

test("Skipping and snoozing change the review batch and can be reset", async ({ page }) => {
  await page.goto("/?case=normal");
  await expect(page.getByText("Checked just now")).toBeVisible();
  await page.getByRole("grid").getByText("docs", { exact: true }).click();
  await page.getByText("Skip this version").click();
  await expect(page.getByText("Review 11 updates")).toBeVisible();
  await page.getByRole("grid").getByText("editor", { exact: true }).click();
  await page.getByText("Snooze for 7 days").click();
  await expect(page.getByText("Review 10 updates")).toBeVisible();
  await page.getByRole('button', { name: 'Show all deferred updates · 2' }).click();
  await expect(page.getByText("Review 12 updates")).toBeVisible();
  await page.evaluate(() => localStorage.setItem("kitkeeper.deferred.v1", JSON.stringify({
    docs: { version: "1.2.9", until: 0 }, editor: { version: "1.3.0", until: Date.now() - 1000 }
  })));
  await page.reload();
  await expect(page.getByText("Review 12 updates")).toBeVisible();
});
