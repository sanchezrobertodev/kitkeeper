import { expect, test, type Page } from "@playwright/test";

const grid = (page: Page) => page.getByRole("grid");
const rows = (page: Page) => grid(page).getByRole("rowgroup").getByRole("row");
const agent = (page: Page) => page.getByRole("combobox", { name: "Agents", exact: true });
async function capture(page: Page, name: string) {
  if (process.env.KITKEEPER_EVIDENCE)
    await page.screenshot({ path: process.env.KITKEEPER_EVIDENCE + "/" + name + ".png", animations: "disabled" });
}
async function start(page: Page) {
  await page.goto("/?case=desktop");
  await expect(page.getByText("Checked just now")).toBeVisible();
}

test("Library switches precede names and Codex only previews an eligible personal binding", async ({ page }) => {
  await start(page);
  const plugin = grid(page).getByRole("switch", { name: "atlas-engineering-workflows enabled" });
  await expect(plugin).toBeChecked();
  const name = grid(page).getByText("atlas-engineering-workflows", {exact:true});
  expect((await plugin.boundingBox())!.x).toBeLessThan((await name.boundingBox())!.x);
  await expect(grid(page).getByText("87", {exact:true}).first()).toBeVisible();
  await capture(page, "library-claude");
  await plugin.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Review changes")).toBeVisible();
  await dialog.getByText("Cancel").click();
  await agent(page).selectOption("codex");
  const toggle = grid(page).getByRole("switch", { name: "docs enabled" });
  await expect(toggle).toBeChecked();
  await expect(grid(page).getByRole("switch")).toHaveCount(1);
  await expect(grid(page).getByRole("columnheader", {name:"Source"})).toBeVisible();
  await expect(grid(page).getByRole("columnheader", {name:"Location"})).toBeVisible();
  await capture(page, "library-codex");
  await toggle.click();
  await expect(dialog.getByText("~/.agents/skills/docs/SKILL.md")).toBeVisible();
  await dialog.getByText("Cancel").click();
  await expect(page.getByRole("complementary")).toHaveCount(0);
  for (const id of ["desktop", "all", "cursor"]) {
    await agent(page).selectOption(id);
    await expect(grid(page).getByRole("switch")).toHaveCount(0);
  }
  expect(await page.evaluate(() => (window as Window & {fixtureRequests: unknown[]}).fixtureRequests)).toEqual([]);
});

test("Filters follow inventory status and columns explain missing data", async ({ page }) => {
  await start(page);
  await agent(page).selectOption("codex");
  const filters = page.getByRole("group", { name:"Filters", exact:true });
  await filters.getByRole("button", { name: "Status" }).click();
  await page.getByRole("menuitemcheckbox", { name:/Disabled in config/ }).click();
  await page.keyboard.press("Escape");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("web-only");
  await filters.getByRole("button", { name: "Clear 1" }).click();
  await filters.getByRole("button", { name: "More filters" }).click();
  await expect(page.getByRole("menuitemcheckbox", {name:/Unused/})).toHaveCount(0);
  await page.getByRole("menuitemcheckbox", {name:/Has issues/}).click();
  await page.keyboard.press("Escape");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("api-only");
  await filters.getByRole("button", {name:"Clear 1"}).click();
  await grid(page).getByRole("button", {name:"Columns"}).click();
  await expect(page.getByRole("menuitemcheckbox", {name:/Uses.*Claude Code only/})).toBeDisabled();
  await expect(page.getByRole("menuitemcheckbox", {name:/Updated.*No dates found/})).toBeDisabled();
  await capture(page, "codex-columns");
  await page.getByRole("menuitemcheckbox", {name:"Location"}).click();
  await page.keyboard.press("Escape");
  await expect(grid(page).getByRole("columnheader", {name:"Location"})).toHaveCount(0);
  await agent(page).selectOption("desktop");
  await filters.getByRole("radio", {name:/Plugins/}).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("desktop-tools");
  await agent(page).selectOption("claude");
  await expect(grid(page).getByRole("columnheader", {name:"Uses"})).toBeVisible();
});

test("Side filters work for Desktop and Codex, and Cursor is visibly beta", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("skillshelf.prefs.v1", JSON.stringify({filterPlacement:"side"})));
  await start(page);
  await expect(agent(page).locator("option[value=cursor]")).toHaveText("Cursor · Beta");
  await agent(page).selectOption("desktop");
  const sidebar = page.getByRole("complementary", {name:"Filters"});
  await expect(sidebar.getByRole("checkbox", {name:/Skills/})).toBeVisible();
  await expect(grid(page).getByRole("columnheader", {name:"Version"})).toBeVisible();
  await capture(page, "desktop-sidebar");
  await sidebar.getByRole("checkbox", {name:/Desktop app/}).check();
  await expect(rows(page)).toHaveCount(1);
  await agent(page).selectOption("codex");
  await sidebar.getByRole("checkbox", {name:/Disabled in config/}).check();
  await expect(rows(page)).toHaveCount(1);
  await page.setViewportSize({width:960, height:600});
  await expect(rows(page).first()).toBeInViewport();
  await grid(page).getByRole("button", {name:"Columns"}).click();
  await expect(page.getByRole("menuitemcheckbox", {name:/Version.*Widen window/})).toBeChecked();
  await page.keyboard.press("End");
  await expect(page.getByRole("menuitemcheckbox", {name:/Compact rows/})).toBeFocused();
  await page.keyboard.press("Escape");
  await expect.poll(() => grid(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await page.getByText("Settings", {exact:true}).first().click();
  await page.getByText("Agents", {exact:true}).first().click();
  await expect(page.getByText(/Tested with sample folders/)).toBeVisible();
  await capture(page, "cursor-beta");
});
