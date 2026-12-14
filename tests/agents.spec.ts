import { expect, test, type Page } from "@playwright/test";

const selector = (page: Page, name: string) => page.getByRole("combobox", { name, exact: true });
const rows = (page: Page) => page.getByRole("grid").getByRole("rowgroup").getByRole("row");
const capture = async (page: Page, name: string) => {
  if (process.env.KITKEEPER_EVIDENCE)
    await page.screenshot({ path: process.env.KITKEEPER_EVIDENCE + "/" + name + ".png", animations: "disabled" });
};

test("One folder, three bindings, distinct copies and a safe scope switch", async ({ page }) => {
  await page.goto("/?case=agents");
  await expect(page.getByText("Checked just now")).toBeVisible();
  const grid = page.getByRole("grid");
  await grid.getByText("docs", { exact: true }).click();
  await grid.press("Control+a");
  await selector(page, "Agents").selectOption("all");
  await expect(page.getByRole("complementary")).toHaveCount(0);
  await expect(page.getByRole("toolbar")).toHaveCount(0);
  await selector(page, "Storage").selectOption("copies");
  await expect(rows(page)).toHaveCount(2);
  await capture(page, "separate-copies");
  await selector(page, "Storage").selectOption("shared");
  await expect(rows(page)).toHaveCount(1);
  await rows(page).first().click();
  const details = page.getByRole("complementary");
  await expect(details.getByText("~/.agents/skills/docs")).toHaveCount(2);
  await expect(details.getByRole("group").getByText("~/.claude/skills/docs")).toBeVisible();
  await expect(details.getByRole("button", { name: /update|uninstall/i })).toHaveCount(0);
  await capture(page, "shared");
  await selector(page, "Agents").selectOption("claude");
  await page.getByRole("button", { name: "Update docs", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Codex, Cursor");
  await capture(page, "shared-update");
});

for (const agent of ["codex", "cursor"]) {
  test(agent + " alone opens a read-only inventory", async ({ page }) => {
    await page.goto("/?case=" + agent + "-only");
    await expect(selector(page, "Agents")).toHaveValue(agent);
    await expect(rows(page).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Rescan folders" })).toBeEnabled();
    await page.setViewportSize({ width: 960, height: 600 });
    await expect(rows(page).first()).toBeInViewport();
    await capture(page, agent + "-only");
    await rows(page).first().click({ button: "right" });
    await expect(page.getByRole("menu")).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /update|uninstall|reinstall/i })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.getByText("Clean Up", { exact: true }).first().click();
    await expect(page.getByText(/Usage, context totals/)).toBeVisible();
    expect(await page.evaluate(() => (window as Window & { fixtureRequests: unknown[] }).fixtureRequests)).toEqual([]);
  });
}

test("Project scope includes parents and globals, excludes siblings and respects disabled entries", async ({ page }) => {
  await page.goto("/?case=agents");
  await expect(page.getByText("Checked just now")).toBeVisible();
  await selector(page, "Agents").selectOption("codex");
  await selector(page, "Project folders").selectOption("/work/web");
  await expect(rows(page)).toHaveCount(3);
  await expect(page.getByText("Disabled in config")).toBeVisible();
  await page.getByText("web-only", { exact: true }).click();
  await capture(page, "codex-project");
  await selector(page, "Project folders").selectOption("/work/api");
  await expect(page.getByRole("complementary")).toHaveCount(0);
  await expect(page.getByText("web-only", { exact: true })).toHaveCount(0);
  await expect(page.getByText("api-only", { exact: true })).toBeVisible();
  await expect(page.getByText("monorepo", { exact: true })).toBeVisible();
  await selector(page, "Project folders").selectOption("");
  await expect(rows(page)).toHaveCount(1);
});

test("Agent settings isolate diagnostics and remove excluded agents", async ({ page }) => {
  await page.goto("/?case=agents");
  await expect(page.getByText("Checked just now")).toBeVisible();
  await page.getByText("Settings", { exact: true }).first().click();
  await page.getByText("Agents", { exact: true }).first().click();
  await expect(page.getByText(/Cannot resolve path/)).toBeVisible();
  await capture(page, "agent-settings");
  await page.getByRole("switch", { name: "Cursor", exact: true }).click();
  await expect(page.getByRole("switch", { name: "Cursor", exact: true })).not.toBeChecked();
  await page.getByText("Library", { exact: true }).first().click();
  await expect(selector(page, "Agents").locator("option[value=cursor]")).toHaveCount(0);
});
