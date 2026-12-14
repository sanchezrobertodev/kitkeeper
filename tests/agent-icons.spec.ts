import { expect, test, type Page } from "@playwright/test";
import { fixtureInventory, fixtureItems } from "../src/dev/fixture";
import { itemClients, projectInventory } from "../src/lib/inventory";

const selector = (page: Page, name: string) => page.getByRole("combobox", { name, exact: true });
const capture = async (page: Page, name: string) => {
  if (process.env.KITKEEPER_EVIDENCE)
    await page.screenshot({ path: process.env.KITKEEPER_EVIDENCE + "/" + name + ".png", animations: "disabled" });
};
const start = async (page: Page) => {
  await page.goto("/?case=agents");
  await expect(page.getByText("Checked just now")).toBeVisible();
};

test("Shared marks switch agents without opening a row or losing the project", async ({ page }) => {
  await start(page);
  const grid = page.getByRole("grid");
  const agents = selector(page, "Agents");
  await agents.click();
  await capture(page, "picker");
  await page.keyboard.press("Escape");
  await selector(page, "Project folders").selectOption("/work/web");
  const docs = grid.getByRole("row").filter({ has: page.getByText("docs", { exact: true }) }).first();
  await expect(docs.locator("[data-agent]")).toHaveCount(3);
  const codex = docs.getByRole("button", { name: /Show Codex in Library/ });
  await expect(codex).toHaveAttribute("title", /Global · Found on disk/);
  const marks = docs.locator("img[data-agent]");
  await expect.poll(() => marks.evaluateAll((icons) => icons.every((logo) => (logo as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await expect(codex.locator("img")).toHaveAttribute("src", /codex-color\.svg|^data:image\/svg/);
  await codex.click();
  await expect(selector(page, "Agents")).toHaveValue("codex");
  await expect(selector(page, "Project folders")).toHaveValue("/work/web");
  await expect(page.getByRole("complementary")).toHaveCount(0);
  const disabled = grid.getByRole("button", { name: /Show Codex in Library.*Disabled in config/ });
  await expect(disabled).toHaveAttribute("title", /work\/web · Disabled/);
  await expect(disabled.locator("[data-agent]")).toHaveCSS("opacity", "0.6");
  await docs.getByRole("button", { name: /Show Cursor in Library/ }).press("Enter");
  await expect(selector(page, "Agents")).toHaveValue("cursor");
  await expect(grid).toBeFocused();
  await expect(page.getByRole("complementary")).toHaveCount(0);
  await expect(grid.getByText("refactor", { exact: true })).toBeVisible();
});

test("The column upgrades once, sorts, and stays hidden after a restart", async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("skillshelf.prefs.v1"))
      localStorage.setItem("skillshelf.prefs.v1", JSON.stringify({ columns: ["version"], compactRows: true, theme: "light" }));
  });
  await start(page);
  await selector(page, "Agents").selectOption("all");
  const grid = page.getByRole("grid");
  const header = grid.getByRole("columnheader", { name: "Agents" });
  await header.getByRole("button").click();
  await expect(header).toHaveAttribute("aria-sort", "ascending");
  await header.getByRole("button").click();
  await expect(header).toHaveAttribute("aria-sort", "descending");
  await expect(grid.getByRole("rowgroup").getByRole("row").first().locator("[data-agent=cursor]")).toHaveCount(1);
  await page.setViewportSize({ width: 960, height: 600 });
  await expect(header).toBeInViewport();
  await expect.poll(() => grid.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await capture(page, "icons-compact");
  await grid.getByRole("button", { name: "Columns", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Agents" }).click();
  await expect(header).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Checked just now")).toBeVisible();
  await expect(header).toHaveCount(0);
  await expect(grid.getByRole("columnheader", { name: "Version" })).toBeVisible();
});

test("Overview counts distinct installations per client and links to the scoped Library", async ({ page }) => {
  await start(page);
  await selector(page, "Agents").selectOption("all");
  await page.getByRole("grid").getByRole("columnheader", { name: "Agents" }).getByRole("button").click();
  await page.getByRole("grid").getByRole("columnheader", { name: "Agents" }).getByRole("button").click();
  await capture(page, "all-agents");
  await selector(page, "Agents").selectOption("claude");
  await page.getByText("Overview", { exact: true }).first().click();
  const counts = page.getByRole("region", { name: "Installations by agent" });
  await expect(counts.getByRole("button", { name: "Codex 4" })).toBeVisible();
  await expect(counts.getByRole("button", { name: "Cursor 3" })).toBeVisible();
  await expect(page.getByText("87", { exact: true }).first()).toBeVisible();
  await capture(page, "overview-agents");
  await selector(page, "Project folders").selectOption("/work/web");
  await counts.getByRole("button", { name: "Codex 3" }).click();
  await expect(selector(page, "Agents")).toHaveValue("codex");
  await expect(page.getByRole("grid").getByRole("rowgroup").getByRole("row")).toHaveCount(3);
});

test("Color marks stay visible in high contrast, including in shared details", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("skillshelf.prefs.v1", JSON.stringify({ palette: "contrast" })));
  await start(page);
  await selector(page, "Agents").selectOption("all");
  await selector(page, "Storage").selectOption("shared");
  await page.getByRole("grid").getByText("docs", { exact: true }).click();
  const icons = page.getByRole("complementary").locator("img[data-agent]");
  await expect(icons).toHaveCount(3);
  await expect(icons.first()).toHaveCSS("filter", /contrast/);
  await capture(page, "contrast");
});

test("An out-of-scope link stays out of the column and Shared, but remains available for change review", () => {
  const inventory = fixtureInventory("agents")!;
  const shared = inventory.installations[0];
  shared.bindings[1].project = "/work/web";
  shared.bindings[2].project = "/work/api";
  shared.bindings.push({ ...shared.bindings[1] });
  const raw = fixtureItems("agents");
  const scope = { agent: "claude", project: "/work/web", filter: "shared" } as const;
  const rows = projectInventory(raw, inventory, scope);
  expect(rows).toHaveLength(1);
  expect(itemClients(rows[0], scope.project)).toEqual(["claude", "codex"]);
  expect(rows[0].installation?.bindings).toHaveLength(4);
  expect(projectInventory(raw, inventory, { ...scope, project: "" })).toHaveLength(0);
  expect(itemClients({ ...raw[0], source: "desktop" }, "")).toEqual(["desktop"]);
});
