import { expect, test, type Page } from "@playwright/test";

const nav = (page: Page, name: string) => page.getByText(name, { exact: true }).first().click();
const agent = (page: Page, name: string) => page.getByRole("combobox", { name: "Agents", exact: true }).selectOption(name);
const calls = (page: Page) => page.evaluate(() => (window as Window & { mcpCalls: string[] }).mcpCalls);
async function capture(page: Page, name: string) {
  if (process.env.KITKEEPER_EVIDENCE)
    await page.screenshot({ path: process.env.KITKEEPER_EVIDENCE + "/" + name + ".png", animations: "disabled" });
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 740 });
  await page.goto("/?case=desktop");
  await expect(page.getByText("Checked just now")).toBeVisible();
});

test("A shared skill can be valid for Claude while missing Codex metadata", async ({ page }) => {
  await page.goto("/?case=desktop&missing-fields");
  const grid = page.getByRole("grid");
  const warning = page.getByText(/Codex requires valid YAML/);
  for (const client of ["codex", "desktop", "claude", "all"]) {
    await agent(page, client);
    await grid.getByText("docs", { exact: true }).first().click();
    if (client === "codex" || client === "all") {
      await expect(warning).toBeInViewport();
      if (client === "codex") await capture(page, "codex-validation");
    } else {
      await expect(warning).toHaveCount(0);
    }
    await page.keyboard.press("Escape");
  }
});

test("Overview centers the active Library row after opening details", async ({ page }) => {
  await nav(page, "Overview");
  await page.getByRole("button", { name: /^palette\b/i }).first().click();
  const grid = page.getByRole("grid");
  await expect(grid).toHaveAttribute("aria-activedescendant", "row-palette");
  await expect(grid.locator("#row-palette")).toBeInViewport({ ratio: 0.95 });
  await capture(page, "overview-jump");
});

test("Desktop shows local Code skills with no extra physical copy or Claude actions", async ({ page }) => {
  await agent(page, "desktop");
  const grid = page.getByRole("grid");
  await expect(page.getByText(/Local Code sessions/)).toBeVisible();
  await expect(grid.getByText("docs", {exact:true})).toHaveCount(1);
  await expect(grid.getByText("desktop-tools", {exact:true})).toBeVisible();
  await expect(grid.getByText("atlas-engineering-workflows")).toHaveCount(0);
  await capture(page, "desktop-skills");
  await nav(page, "Clean Up");
  await expect(page.getByRole("button", { name: /desktop-tools/ })).toBeVisible();
  await agent(page, "codex");
  await nav(page, "Overview");
  await expect(page.getByRole("button", {name: /monorepo/})).toBeVisible();
  await capture(page, "codex-overview");
  await nav(page, "Clean Up");
  await expect(page.getByText("Incomplete skill metadata")).toBeVisible();
  await expect(page.getByText("Disabled in config")).toBeVisible();
  await capture(page, "codex-cleanup");
  await page.getByRole("button", { name: /web-only/ }).click();
  await expect(grid.getByText("web-only", { exact: true })).toBeInViewport();
  await agent(page, "all");
  await expect(grid.getByText("docs", {exact:true})).toHaveCount(2);
});

test("Clean Up shows scoped icons and preserves names at minimum window width", async ({ page }) => {
  await agent(page, "all");
  await nav(page, "Clean Up");
  const shared = page.getByRole("button", { name: /^docs .*Claude Code/ });
  await expect(shared.locator("img[data-agent]")).toHaveCount(4);
  for (const id of ["claude", "codex", "cursor", "desktop"]) {
    await expect(shared.locator(`img[data-agent="${id}"]`)).toBeVisible();
  }
  await expect(page.getByRole("button", { name: /web-only/ }).locator("img[data-agent=codex]")).toBeVisible();
  await expect(page.getByText(/Cannot resolve path/).locator("img[data-agent=cursor]")).toBeVisible();
  await capture(page, "cleanup-icons");
  await page.setViewportSize({ width: 960, height: 600 });
  await expect(shared.getByText("Claude Desktop", { exact: true })).toBeInViewport({ ratio: 1 });
  expect(await shared.evaluate((row) => row.scrollWidth <= row.clientWidth)).toBe(true);
  await capture(page, "cleanup-icons-narrow");
  await shared.click();
  await expect(page.getByRole("grid")).toBeVisible();
});

test("Desktop servers include shared Code config and Codex tests require confirmation", async ({ page }) => {
  await nav(page, "Integrations");
  await agent(page, "desktop");
  await expect(page.getByText("desktop-files")).toBeVisible();
  await expect(page.getByText("rea", {exact:true})).toHaveCount(1);
  await expect(page.getByRole("button", {name:/Test connection/})).toHaveCount(0);
  await capture(page, "desktop-mcp");
  await agent(page, "claude");
  await expect(page.getByText("desktop-files")).toHaveCount(0);
  await agent(page, "codex");
  await page.getByRole("button", {name:"Test Codex servers"}).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/launch programs/)).toBeVisible();
  expect(await calls(page)).toEqual([]);
  await dialog.getByRole("button", {name:"Test connection"}).click();
  await expect(page.getByRole("listitem").filter({has: page.getByText("rea", {exact:true})}).filter({hasText:"Connected"})).toHaveCount(1);
  expect(await calls(page)).toEqual(["codex"]);
  await capture(page, "codex-test");
  await agent(page, "all");
  await expect(page.getByRole("listitem").filter({has: page.getByText("rea", {exact:true})}).filter({hasText:"Connected"})).toHaveCount(1);
  await capture(page, "codex-mcp");
});

test("All agents can browse the marketplace and standalone installs preview an explicit destination", async ({ page }) => {
  await agent(page, "all");
  await nav(page, "Discover");
  await expect(page.getByText(/Claude Code marketplace/)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Install / }).first()).toBeVisible();
  await capture(page, "discover-all");
  for (const name of ["codex", "cursor"]) {
    await agent(page, name);
    await expect(page.getByText(/Skills in other folders/)).toBeVisible();
    await page.getByRole("button", {name:"Skill from GitHub"}).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("GitHub").fill("https://github.com/example/tools");
    await dialog.getByText("Inspect", {exact:true}).click();
    await dialog.getByText("Review changes").click();
    await expect(dialog.getByText("~/" + (name === "codex" ? ".agents" : ".cursor") + "/skills/release-notes")).toBeVisible();
    await dialog.getByText("Cancel").click();
  }
});
