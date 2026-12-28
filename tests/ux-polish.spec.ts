import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 960, height: 600 } });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const agent = (page: Page, value: string) => page.getByRole("combobox", { name: "Agents", exact: true }).selectOption(value);
const calls = (page: Page) => page.evaluate(() => (window as Window & { mcpCalls: string[] }).mcpCalls);
const actions = (page: Page) => page.evaluate(() => (window as Window & { fixtureRequests: unknown[] }).fixtureRequests);
const card = (page: Page) => page.getByRole("button", { name: /^MCP servers \d+ /i });
async function start(page: Page, scenario = "desktop") {
  await page.goto("/?case=" + scenario);
  await expect(page.getByText("Checked just now")).toBeVisible();
}
async function capture(page: Page, name: string) {
  if (process.env.KITKEEPER_EVIDENCE)
    await page.screenshot({ path: process.env.KITKEEPER_EVIDENCE + "/" + name + ".png", animations: "disabled" });
}

test("Overview counts local servers before and after checks and clears a previous search", async ({ page }) => {
  await start(page);
  await button(page, "Overview").click();
  const stat = card(page);
  await expect(stat).toContainText("Not checked yet");
  const count = Number((await stat.innerText()).match(/\d+/)?.[0]);
  expect(count).toBeGreaterThan(1);
  await capture(page, "overview-before-check");
  await stat.click();
  const inventory = page.getByRole("region", { name: /^(MCP|Integrations)$/ });
  await expect(inventory.getByRole("listitem")).toHaveCount(count);
  expect(await calls(page)).toEqual([]);
  await button(page, "Test connection to rea").click();
  await expect(inventory.getByText("Connected", { exact: true }).first()).toBeVisible();
  await page.getByRole("searchbox").fill("does-not-exist");
  await button(page, "Overview").click();
  await expect(stat).toHaveAccessibleName(new RegExp("^MCP servers " + count + " ", "i"));
  await expect(stat).toContainText("Connected · 1");
  await expect(stat).toContainText("Not checked yet · " + (count - 1));
  await stat.click();
  await expect(page.getByRole("searchbox")).toHaveValue("");
  await expect(inventory.getByRole("listitem")).toHaveCount(count);
  expect(await calls(page)).toEqual(["rea"]);

  await button(page, "Test all Claude servers").click();
  const consent = page.getByRole("dialog").getByRole("button", { name: "Test all Claude servers" });
  if (await consent.isVisible()) await consent.click();
  await expect(inventory.getByText("Claude Docs", { exact: true })).toBeVisible();
  await button(page, "Overview").click();
  await expect(stat).toHaveAccessibleName(new RegExp("^MCP servers " + count + " ", "i"));
  await expect(stat).toContainText("Connectors · 2");
  await expect(stat).toContainText("Problems ·");
  await capture(page, "overview-checked");
  await agent(page, "cursor");
  await expect(stat).toContainText("Configuration only");
  await expect(stat).not.toContainText("Connected");
  await capture(page, "cursor-overview");
  await agent(page, "all");
  await expect(stat).toContainText("In local configuration");
  await capture(page, "all-servers");
  await agent(page, "codex");
  await expect(stat).toContainText("Not checked yet");
  await expect(stat).not.toContainText("Connectors ·");
  expect(await calls(page)).toEqual(["rea", "all"]);
});

test("Codex reports personal health separately and Desktop keeps its own inventory", async ({ page }) => {
  await start(page);
  await agent(page, "codex");
  await button(page, "Overview").click();
  const stat = card(page);
  await expect(stat).toHaveAccessibleName(/^MCP servers 1 .*Not checked yet/i);
  await stat.click();
  await button(page, "Test Codex servers").click();
  expect(await calls(page)).toEqual([]);
  await page.getByRole("dialog").getByRole("button", { name: "Test connection" }).click();
  await expect(page.getByRole("region", { name: /^(MCP|Integrations)$/ }).getByRole("listitem").filter({ hasText: "Connected" })).toHaveCount(1);
  await button(page, "Overview").click();
  await expect(stat).toHaveAccessibleName(/^MCP servers 1 .*Connected · 1/i);
  await capture(page, "codex-health");
  await agent(page, "desktop");
  await page.getByRole("combobox", { name: "Project folders" }).selectOption("/work/web");
  await expect(stat).toHaveAccessibleName(/^MCP servers 2 .*Configuration only/i);
  await expect(stat).not.toContainText("Connected");
  await capture(page, "desktop-scope");
  await stat.click();
  await expect(page.getByText("Configured servers · 2")).toBeVisible();
  expect(await calls(page)).toEqual(["codex"]);
});

for (const [provider, status] of [["claude", "Rejected"], ["claude", "Disabled"], ["codex", "Disabled"]]) {
  test(`Overview treats ${provider} ${status} as inactive after a direct check`, async ({ page }) => {
    await start(page, "desktop&checkState=" + status.toLowerCase());
    await agent(page, provider);
    await button(page, "Integrations").click();
    if (provider === "codex") {
      await button(page, "Test Codex servers").click();
      await page.getByRole("dialog").getByRole("button", { name: "Test connection" }).click();
    } else {
      await button(page, "Test connection to rea").click();
    }
    const inventory = page.getByRole("region", { name: "Integrations" });
    const row = inventory.getByRole("listitem").filter({ has: page.getByText("rea", { exact: true }) });
    await expect(row.getByText(status, { exact: true })).toBeVisible();
    await button(page, "Overview").click();
    await expect(card(page)).toContainText("Disabled or rejected · 1");
    await expect(card(page)).not.toContainText("Problems ·");
    expect(await calls(page)).toEqual([provider === "codex" ? "codex" : "rea"]);
  });
}

test("Reset preview clears the whole draft, preserving saved profiles and installed settings", async ({ page }) => {
  await start(page, "profiles");
  await button(page, "Clean Up").click();
  const area = page.getByRole("region", { name: "Session preview" });
  await area.getByRole("button", { name: /Session preview/ }).click();
  const toggle = area.getByRole("switch", { name: /atlas/ });
  const saved = area.getByRole("combobox", { name: "Saved profiles" });
  const reset = area.getByRole("button", { name: "Reset preview" });
  const dirty = area.getByText("Unsaved changes", { exact: true });
  const budget = area.getByLabel("Token budget");
  const name = area.getByPlaceholder("Profile name");
  const keep = area.getByLabel("Keep");
  await expect(reset).toBeDisabled();
  await toggle.click();
  await expect(dirty).toBeVisible();
  await toggle.click();
  await expect(dirty).toHaveCount(0);
  await toggle.click();
  await budget.fill("850");
  await name.fill("Focus");
  await area.getByText("Save profile").click();
  await expect(saved).toHaveValue("Focus");
  await expect(dirty).toHaveCount(0);
  await keep.check();
  await budget.fill("1000");
  await name.fill("Discard me");
  await expect(dirty).toBeVisible();
  await expect(toggle).toBeDisabled();
  await reset.scrollIntoViewIfNeeded();
  await capture(page, "preview-edits");
  await reset.press("Enter");
  await expect(budget).toHaveValue("2000");
  await expect(keep).not.toBeChecked();
  await expect(toggle).toBeChecked();
  await expect(toggle).toBeEnabled();
  await expect(name).toHaveValue("");
  await expect(saved).toHaveValue("");
  await expect(reset).toBeDisabled();
  await expect(dirty).toHaveCount(0);
  await saved.selectOption("Focus");
  await expect(budget).toHaveValue("850");
  await expect(toggle).not.toBeChecked();
  await expect(dirty).toHaveCount(0);
  await reset.click();
  await expect(toggle).toBeChecked();
  expect(await actions(page)).toEqual([]);
});

test("Activity and Log support keyboard navigation, valid references and focus return", async ({ page }) => {
  await start(page);
  const panel = page.getByRole("region", { name: "Activity and log" });
  const body = panel.getByRole("tabpanel");
  const activity = panel.getByRole("tab", { name: "Activity" });
  const log = panel.getByRole("tab", { name: /^Log/ });
  const references = async () => {
    const refs = panel.locator("[aria-controls]");
    await expect(refs).toHaveCount(3);
    expect(await refs.evaluateAll((nodes) => nodes.every((el) =>
      document.getElementById(el.getAttribute("aria-controls")!)?.getAttribute("role") === "tabpanel"))).toBe(true);
  };
  await references();
  await expect(body).toHaveCount(0);
  await activity.press("ArrowLeft");
  await expect(log).toBeFocused();
  await expect(body).toHaveAccessibleName(/^Log/);
  await expect(log).toHaveAttribute("tabindex", "0");
  await expect(activity).toHaveAttribute("tabindex", "-1");
  await references();
  await log.press("ArrowRight");
  await expect(activity).toBeFocused();
  await expect(body).toHaveAccessibleName("Activity");
  await activity.press("End");
  await expect(log).toBeFocused();
  await log.press("Home");
  await expect(activity).toBeFocused();
  await body.press("Escape");
  await expect(activity).toBeFocused();
  await references();
  const toggle = panel.getByRole("button", { name: /Show panel/ });
  await toggle.press("Enter");
  await activity.press("ArrowRight");
  await capture(page, "log-keyboard");
  await body.press("Escape");
  await expect(toggle).toBeFocused();
  await references();
  await page.getByRole("grid").press("Control+j");
  await body.press("Control+j");
  await expect(page.getByRole("grid")).toBeFocused();
  await expect(body).toHaveCount(0);
});

test("Tray review events open the correct selection without submitting anything", async ({ page }) => {
  await start(page, "normal");
  const emit = (id: string) => page.evaluate((detail) => window.dispatchEvent(new CustomEvent("fixture-tray", { detail })), id);
  const dialog = page.getByRole("dialog");
  await emit("review:docs");
  await expect(dialog.getByRole("heading")).toContainText("docs");
  await expect(dialog.getByRole("listitem")).toHaveCount(1);
  await capture(page, "tray-single");
  await dialog.getByText("Cancel").click();
  await emit("review-all");
  await expect(dialog.getByRole("heading")).toHaveText(/Review \d+ updates/);
  expect(await dialog.getByRole("listitem").count()).toBeGreaterThan(1);
  await page.keyboard.press("Escape");
  await emit("review:missing");
  await expect(dialog).toHaveCount(0);
  expect(await actions(page)).toEqual([]);
});
