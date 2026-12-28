import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { setup, compareSetup, parseSetup, type Setup } from "../src/lib/portable";
import { inScope } from "../src/lib/inventory";
import { fixtureItems } from "../src/dev/fixture";
import type { Settings } from "../src/types";

const capture = async (page: Page, name: string) => {
  if (process.env.KITKEEPER_EVIDENCE)
    await page.screenshot({ path: process.env.KITKEEPER_EVIDENCE + "/" + name + ".png", animations: "disabled" });
};
const start = async (page: Page) => {
  await page.goto("/?case=agents");
  await expect(page.getByText("Checked just now")).toBeVisible();
};
const calls = (page: Page) => page.evaluate(() => (window as Window & { mcpCalls: string[] }).mcpCalls);
const actions = (page: Page) => page.evaluate(() => (window as Window & { fixtureRequests: unknown[] }).fixtureRequests);
const send = async (page: Page, data: Setup) => page.locator('input[type="file"]').setInputFiles({
  name: "setup.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)),
});

test("MCP browsing is passive and a Claude test leaves namesakes unchecked", async ({ page }) => {
  await start(page);
  await page.getByText("Integrations", { exact: true }).first().click();
  const picker = page.getByRole("combobox", { name: "Agents" });
  await expect(page.getByRole("button", { name: "Test connection to rea" })).toBeVisible();
  await picker.selectOption("all");
  await expect(page.getByText("rea", { exact: true })).toHaveCount(3);
  // Details can explain where to test, but All agents must never offer the test itself.
  const shared = page.getByRole("listitem").filter({ has: page.getByText("rea", { exact: true }) })
    .filter({ hasText: "Claude Code" });
  await shared.locator("summary").press("Enter");
  await expect(shared.getByRole("button", { name: "View in Claude Code" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Test connection/, includeHidden: true })).toHaveCount(0);
  expect(await calls(page)).toEqual([]);
  await shared.locator("summary").press("Enter");
  await page.getByRole("searchbox").fill("cursor");
  await expect(page.getByText("rea", { exact: true })).toHaveCount(1);
  await page.getByRole("searchbox").fill("");
  await expect(page.getByText("rea", { exact: true })).toHaveCount(3);
  await capture(page, "mcp-inventory");
  expect(await calls(page)).toEqual([]);
  await picker.selectOption("claude");
  await page.getByRole("button", { name: "Test connection to rea" }).click();
  await expect(page.getByText("Connected", { exact: true }).first()).toBeVisible();
  await picker.selectOption("all");
  const same = page.getByRole("listitem").filter({ has: page.getByText("rea", { exact: true }) });
  await expect(same.filter({hasText:"Connected"})).toHaveCount(1);
  await expect(same.filter({hasText:"Not checked yet"})).toHaveCount(2);
  await capture(page, "mcp-tested");
  await picker.selectOption("cursor");
  await page.getByRole("combobox", { name: "Project folders" }).selectOption("/work/api");
  await expect(page.getByText("rea", { exact: true })).toHaveCount(0);
  expect(await calls(page)).toEqual(["rea"]);
});

test("Setup omits secrets and skips ambiguous targets and unknown versions", () => {
  const item = fixtureItems("agents")[0];
  const current = setup([{ ...item, description: "secret", repoUrl: "https://secret@host", path:"C:/secret",
    meta: { apiKey: "secret" } }, { ...item, name: "second", origin: "https://secret@host", version:"file:/secret" }],
    undefined, { projects: ["C:/secret"] } as Settings);
  const text = JSON.stringify(current.manifest);
  expect(text).not.toContain("secret");
  const incoming = parseSetup(text);
  incoming.entries[0].enabled = false;
  incoming.entries.push(incoming.entries[0]);
  expect(compareSetup(incoming, current, {}).requests).toEqual([]);
  expect(() => parseSetup(JSON.stringify({ ...incoming, version: 2 }))).toThrow();
});

test("Export, compare, cancel, restore and reapply a portable setup", async ({ page }) => {
  await start(page);
  await page.getByText("Settings", { exact: true }).first().click();
  await page.getByText("Agents", { exact: true }).first().click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", {name:"Export JSON"}).click();
  const data = parseSetup(await readFile(await (await download).path(), "utf8"));
  expect(JSON.stringify(data)).not.toMatch(/\/work|~\/|\.claude\/|\.agents\/|C:\\/);
  data.entries = data.entries.filter((e) => e.kind === "plugin" || e.name === "web-only");
  data.entries.find((e) => e.kind === "plugin")!.enabled = false;
  await send(page, data);
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox").selectOption("/work/web");
  await expect(dialog.getByText("Already matches")).toBeVisible();
  await capture(page, "restore");
  await dialog.getByText(/Review restore/).click();
  await dialog.getByText("Cancel").click();
  expect(await actions(page)).toEqual([]);
  await send(page, data);
  await dialog.getByText(/Review restore/).click();
  await dialog.getByText("Apply changes").click();
  await expect.poll(() => actions(page)).toHaveLength(1);
  const exportButton = page.getByRole("button", { name: "Export JSON" });
  await expect(exportButton).toBeDisabled();
  await expect(exportButton).toBeEnabled();
  const result = page.waitForEvent("download");
  await exportButton.click();
  await capture(page, "restored");
  const restored = parseSetup(await readFile(await (await result).path(), "utf8"));
  expect(restored.entries.find((e) => e.kind === "plugin")?.enabled).toBe(false);
  await expect(page.getByRole("button", {name:"Compare JSON"})).toBeEnabled();
  await send(page, data);
  await expect(dialog.getByText("No changes to apply")).toBeVisible();
});
test("Restoring scan preferences requires explicit review and does not run installers", async ({ page }) => {
  await start(page);
  await page.getByText("Settings", { exact: true }).first().click();
  await page.getByText("Agents", { exact: true }).first().click();
  const cursor = page.getByRole("switch", {name:"Cursor", exact:true});
  await send(page, {format:"kitkeeper",version:1,excluded:["cursor"],entries:[]});
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name:/Include in scans/ }).click();
  await expect(page.getByRole("switch", {name:"Cursor", exact:true, includeHidden:true})).toBeChecked();
  await dialog.getByText("Apply changes").click();
  await expect(page.getByRole("dialog").getByText("No changes to apply")).toBeVisible();
  await dialog.getByText("Close").click();
  await expect(cursor).not.toBeChecked();
  expect(await actions(page)).toEqual([]);
});
test("An individual plugin check works before any full Claude report", async ({ page }) => {
  await start(page);
  await page.getByText("Integrations", { exact: true }).first().click();
  const row = page.getByRole("listitem").filter({ has: page.getByText("plugin-notes", { exact: true }) });
  await row.getByRole("button", { name: "Test connection to plugin-notes" }).click();
  await expect(row.getByText("Connected", {exact:true})).toBeVisible();
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  const servers = page.getByRole("button", { name: /^MCP servers \d+ /i });
  await expect(servers).toContainText("Connected · 1");
  await page.getByRole("combobox", { name: "Agents" }).selectOption("all");
  await expect(servers).toContainText("Connected · 1");
  await servers.click();
  await expect(row.getByText("Connected", {exact:true})).toBeVisible();
  await page.getByText("Library", { exact: true }).first().click();
  await page.getByText("Integrations", { exact: true }).first().click();
  await expect(row.getByText("Connected", {exact:true})).toBeVisible();
  expect(await calls(page)).toEqual(["plugin:atlas-engineering-workflows:plugin-notes"]);
});
test("Library storage filters do not hide plugin MCP servers", async ({ page }) => {
  await start(page);
  const storage = page.getByRole("combobox", { name: "Storage" });
  for (const value of ["shared", "copies"]) {
    await storage.selectOption(value);
    await page.getByText("Integrations", { exact: true }).first().click();
    await expect(page.getByRole("button", {name:"Test connection to plugin-notes"})).toBeVisible();
    await page.getByText("Library", { exact: true }).first().click();
    await expect(storage).toHaveValue(value);
  }
  expect(await calls(page)).toEqual([]);
});
test("MCP project matching normalizes drive and UNC paths without folding Unix paths", () => {
  expect(inScope("C:/Users/Alice/app", "c:\\Users\\Alice\\app")).toBe(true);
  expect(inScope("C:\\Users\\Alice\\APP\\", "C:/users/alice/App/nested")).toBe(true);
  expect(inScope("//host/share/App", "\\\\HOST\\share\\app")).toBe(true);
  expect(inScope("//host/share/App", "\\\\?\\UNC\\host\\Share\\App")).toBe(true);
  expect(inScope("C:/Users/Alice/app", "C:\\Users\\Alice\\apple")).toBe(false);
  expect(inScope("/work/App", "/work/app")).toBe(false);
  expect(inScope("/work/App", "/work/App/child")).toBe(true);
  expect(inScope("/work/App", "")).toBe(false);
});
