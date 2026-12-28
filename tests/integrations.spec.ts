import { expect, test, type Page } from "@playwright/test";

const agent = (page: Page, value: string) => page.getByRole("combobox", { name: "Agents", exact: true }).selectOption(value);
const calls = (page: Page) => page.evaluate(() => (window as Window & { mcpCalls: string[] }).mcpCalls);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
async function open(page: Page, scenario = "") {
  await page.goto("/?case=desktop" + scenario);
  await expect(page.getByText("Checked just now")).toBeVisible();
  await button(page, "Integrations").click();
}
async function discover(page: Page, name = "Load connectors") {
  await button(page, name).click();
  await page.getByRole("dialog").getByRole("button", { name }).click();
}
async function capture(page: Page, name: string) {
  if (process.env.KITKEEPER_EVIDENCE)
    await page.screenshot({ path: process.env.KITKEEPER_EVIDENCE + "/" + name + ".png", animations: "disabled" });
}

test("Codex apps require consent, retain access state, and stay separate from server tests", async ({ page }) => {
  await open(page);
  await agent(page, "codex");
  await button(page, "Load connectors").click();
  await expect(page.getByRole("dialog")).toContainText("Codex CLI");
  await button(page, "Cancel").click();
  expect(await calls(page)).toEqual([]);
  await discover(page);
  const section = page.getByRole("region", { name: "Integrations" });
  const drive = section.getByRole("listitem").filter({ hasText: "Google Drive" });
  await expect(drive).toContainText("Available");
  await expect(drive.getByRole("button")).toHaveCount(0);
  await expect(section.getByRole("listitem").filter({ hasText: "Linear" })).toContainText("Disabled");
  await expect(section.getByText("Connected", { exact: true })).toHaveCount(0);
  await capture(page, "codex-integrations");
  await page.getByRole("checkbox", { name: /Connectors/ }).check();
  await expect(section.getByRole("listitem")).toHaveCount(2);
  await page.getByRole("checkbox", { name: /Disabled/ }).check();
  await expect(section.getByRole("listitem")).toHaveCount(1);
  await button(page, "Library").click();
  await button(page, "Integrations").click();
  await expect(drive).toBeVisible();
  await discover(page, "Refresh connectors");
  await expect(button(page, "Refresh connectors")).toBeEnabled();
  await expect(drive).toHaveCount(1);
  await agent(page, "cursor");
  await expect(drive).toHaveCount(0);
  await expect(button(page, "Load connectors")).toHaveCount(0);
  expect(await calls(page)).toEqual(["connectors:codex", "connectors:codex"]);
});

test("Claude Desktop shares the Code account report without duplicate rows or server actions", async ({ page }) => {
  await open(page);
  await agent(page, "desktop");
  await discover(page);
  const section = page.getByRole("region", { name: "Integrations" });
  const rows = section.getByRole("listitem");
  await expect(rows.filter({ hasText: "Atlassian" })).toContainText("Needs sign-in");
  await expect(rows.filter({ hasText: "Atlassian" }).getByRole("button")).toHaveCount(0);
  await expect(section.getByText(/Reported by Claude Code.*Desktop may/)).toBeVisible();
  await capture(page, "desktop-integrations");
  await agent(page, "claude");
  await expect(section.getByText("Google Drive")).toHaveCount(1);
  await expect(button(page, "Test connection to Atlassian")).toBeVisible();
  await expect(section.getByText('claude mcp login "claude.ai Atlassian"')).toBeVisible();
  await discover(page, "Test all Claude servers");
  await expect(section.getByText("Claude Docs")).toHaveCount(1);
  await expect(section.getByText("Google Drive")).toHaveCount(0);
  await page.getByRole("searchbox").fill("claude.ai");
  await expect(rows).toHaveCount(2);
  await button(page, "Overview").click();
  await page.getByRole("button", { name: /^MCP servers 7 In local configuration .*Connectors · 2/i }).click();
  await expect(page.getByRole("searchbox")).toHaveValue("");
  await agent(page, "desktop");
  await expect(section.getByText("Claude Docs")).toHaveCount(1);
  await agent(page, "codex");
  await discover(page);
  await expect(section.getByText("Google Drive")).toHaveCount(1);
  await agent(page, "all");
  await expect(page.getByRole("checkbox", { name: /Connectors/ })).toBeVisible();
  await capture(page, "all-integrations");
  await page.getByRole("checkbox", { name: /Connectors/ }).check();
  await expect(rows).toHaveCount(4);
  await capture(page, "account-connectors");
  await expect(rows.getByRole("button")).toHaveCount(0);
  expect(await calls(page)).toEqual(["connectors:claude", "all", "connectors:codex"]);
});

test("Concurrent Claude connector checks keep both results and respect a newer account report", async ({ page }) => {
  await page.clock.install();
  await open(page);
  await discover(page);
  const drive = button(page, "Test connection to Google Drive");
  const atlas = button(page, "Test connection to Atlassian");
  const row = page.getByRole("listitem").filter({ has: atlas });
  await expect(row).toContainText("Needs sign-in");
  await page.clock.pauseAt(new Date(Date.now() + 60_000));

  // Refresh the same names while a check is in flight. The older result must be discarded.
  await atlas.click();
  await discover(page, "Refresh connectors");
  await page.clock.runFor(1000);
  await expect(atlas).toBeEnabled();
  await expect(row).toContainText("Needs sign-in");

  // Drive finishes first. Its new status must not invalidate the pending Atlassian check.
  await drive.click();
  await atlas.click();
  await expect(drive).toBeDisabled();
  await expect(atlas).toBeDisabled();
  await page.clock.runFor(1000);
  await expect(row).toContainText("Connected");
  await expect(drive).toBeEnabled();
  await expect(atlas).toBeEnabled();
});

test("Claude batch checks require consent from both entry points and preserve policy decisions", async ({ page }) => {
  await open(page);
  const testAll = "Test all Claude servers";
  await button(page, "Clean Up").click();
  await button(page, testAll).click();
  await expect(page.getByRole("dialog")).toContainText("refresh account connectors");
  await button(page, "Cancel").click();
  expect(await calls(page)).toEqual([]);
  await button(page, "Integrations").click();
  await discover(page, testAll);
  const rows = page.getByRole("region", { name: "Integrations" }).getByRole("listitem");
  const blocked = rows.filter({ hasText: /Rejected|Disabled/ });
  await expect(blocked).toHaveCount(2);
  await expect(blocked.getByRole("button", { name: /Test connection/ })).toHaveCount(0);
  await blocked.filter({ hasText: "Rejected" }).click({ button: "right" });
  await page.getByText("Remove server", { exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("claude mcp logout");
  await capture(page, "remote-removal");
  await button(page, "Cancel").click();
  await page.getByRole("radio", { name: /Problems/ }).click();
  await expect(blocked).toHaveCount(0);
  await button(page, "Overview").click();
  await expect(page.getByText(/Disabled or rejected · 2/)).toBeVisible();
  expect(await calls(page)).toEqual(["all"]);
});

for (const mode of ["trusted", "untrusted", "unknown"]) {
  test("Inherited project rows use " + mode + " trust without launching programs", async ({ page }) => {
    await open(page, "&layers=" + mode);
    await page.getByRole("combobox", { name: "Project folders" }).selectOption("/work/api");
    const rows = page.getByRole("region", { name: "Integrations" }).getByRole("listitem");
    const file = rows.filter({ hasText: "from-parent" });
    await expect(file).toContainText("Read-only");
    await expect(file.getByRole("button")).toHaveCount(0);
    await agent(page, "codex");
    await expect(page.getByRole("alert")).toContainText("/work/api/.codex/config.toml");
    await expect(rows.filter({ hasText: "rea" })).toHaveCount(2);
    await expect(rows.filter({ hasText: mode === "trusted" ? "Overridden" : mode === "untrusted" ? "Untrusted project" : "Trust unknown" })).toHaveCount(1);
    if (mode !== "trusted") await expect(rows.filter({ hasText: "Overridden" })).toHaveCount(0);
    expect(await calls(page)).toEqual([]);
    await capture(page, "project-" + mode);
  });
}

for (const result of ["empty", "error"]) {
  test("Connector discovery keeps the local inventory on " + result, async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 600 });
    await open(page, "&connectors=" + result);
    await agent(page, "codex");
    await discover(page);
    if (result === "error") {
      await expect(page.getByRole("alert")).toContainText("Couldn’t load connectors");
      await expect(page.getByText("Private diagnostic")).toHaveCount(0);
      await agent(page, "claude");
      await expect(page.getByText(/Couldn’t load connectors/)).toHaveCount(0);
      await agent(page, "codex");
    } else {
      await expect(page.getByText("Connectors · 0")).toBeVisible();
    }
    await expect(page.getByText("rea", { exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(960);
    await capture(page, "connectors-" + result);
  });
}
