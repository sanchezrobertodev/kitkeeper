import { expect, test, type Page } from "@playwright/test";

const capture = async (page: Page, name: string) => {
  if (process.env.KITKEEPER_EVIDENCE)
    await page.screenshot({ path: process.env.KITKEEPER_EVIDENCE + "/" + name + ".png", animations: "disabled" });
};
const nav = (page: Page, label: string) => page.getByText(label, {exact:true}).first().click();
const agent = (page: Page) => page.getByRole("combobox", {name:"Agents", exact:true});
const settings = async (page: Page) => {
  await nav(page, "Settings");
  await nav(page, "Agents");
};
const sw = (page: Page, name:string) => page.getByRole("switch",{name,exact:true});

test("0.14 preferences survive startup offline and additional scans require a choice", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("skillshelf.prefs.v1", JSON.stringify({
    favorites:["skill:docs", "skill:docs", null], palette:"graphite", theme:"light", filterPlacement:"top", language:"en"
  })));
  await page.route("**/*", async (route) => {
    if (new URL(route.request().url()).hostname === "127.0.0.1") await route.continue();
    else await route.abort();
  });
  await page.goto("/?case=upgrade");
  await expect(page.getByText("Checked just now")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme","light");
  await expect(page.locator("html")).toHaveAttribute("data-palette","graphite");
  await expect(page.getByRole("grid").getByRole("button", { name:"Remove from favorites" })).toHaveCount(1);
  await expect(agent(page).locator("option")).toHaveCount(1);
  await capture(page, "upgrade");
  await page.getByRole("button",{ name:"Set up agents" }).click();
  await expect(sw(page,"Claude Code")).toBeChecked();
  await expect(sw(page,"Codex")).not.toBeChecked();
  await expect(sw(page,"Cursor")).not.toBeChecked();
  await expect(sw(page,"Codex personal skill switches")).toBeDisabled();
  await expect(sw(page,"Claude standalone skill installs")).not.toBeChecked();
  await expect(sw(page,"Codex skill installs in ~/.agents/skills (shared)")).not.toBeChecked();
  await expect(sw(page,"Cursor skill installs in ~/.cursor/skills")).toBeDisabled();
  await expect(sw(page,"Claude plugin switches from profiles and imports")).not.toBeChecked();
  await capture(page,"agent-permissions");
  await sw(page,"Codex").click();
  await expect(sw(page,"Codex personal skill switches")).toBeEnabled();
  await nav(page, "Library");
  await expect(page.getByRole("button",{ name:"Set up agents" })).toHaveCount(0);
  await agent(page).selectOption("codex");
  await expect(page.getByRole("grid").getByRole("switch", {name:/docs enabled/})).toBeDisabled();
  await page.getByRole("grid").getByText("docs", {exact:true}).click();
  await expect(page.getByText(/Enable in Settings/)).toBeVisible();
  await expect(page.getByText("Disable in Codex")).toHaveCount(0);
  await settings(page);
  await sw(page,"Codex personal skill switches").click();
  await nav(page, "Library");
  await page.getByRole("grid").getByText("docs", {exact:true}).click();
  await expect(page.getByText("Disable in Codex")).toBeVisible();
  await settings(page);
  await sw(page,"Codex").click();
  await expect(sw(page,"Codex personal skill switches")).not.toBeChecked();
  await sw(page,"Codex").click();
  await expect(sw(page,"Codex personal skill switches")).not.toBeChecked();
  expect(await page.evaluate(() => (window as Window & { fixtureRequests: unknown[] }).fixtureRequests)).toEqual([]);
});

test("No agent selected, and preview-only features never queue changes", async ({page}) => {
  await page.goto("/?case=upgrade");
  await expect(page.getByText("Checked just now")).toBeVisible();
  await nav(page, "Clean Up");
  const planner = page.getByRole("region",{name:"Session preview"});
  await planner.getByRole("button",{name:/Session preview/}).click();
  await planner.getByRole("switch",{name:/atlas/}).click();
  await expect(planner.getByRole("button",{name:/Review profile/})).toBeDisabled();
  await settings(page);
  await sw(page,"Claude Code").click();
  await expect(sw(page,"Claude Code")).not.toBeChecked();
  await nav(page,"Library");
  await expect(page.getByRole("grid").getByText("docs",{exact:true})).toHaveCount(0);
  await settings(page);
  await sw(page,"Claude Code").click();
  await expect(sw(page,"Claude standalone skill installs")).toBeEnabled();
  await nav(page,"Discover");
  await page.getByRole("button",{name:"Skill from GitHub"}).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("GitHub").fill("https://github.com/example/tools");
  await dialog.getByText("Inspect", {exact:true}).click();
  await expect(dialog.getByText(/Enable in Settings/)).toBeVisible();
  await expect(dialog.getByText("Review changes")).toHaveCount(0);
});
