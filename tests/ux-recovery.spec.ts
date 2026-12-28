import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 960, height: 600 } });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const agents = (page: Page) => page.getByRole("combobox", { name: "Agents", exact: true });
async function open(page: Page, scenario = "desktop") {
  await page.goto("/?case=" + scenario);
  await expect(page.getByText("Checked just now")).toBeVisible();
}
async function capture(page: Page, name: string) {
  if (process.env.KITKEEPER_EVIDENCE)
    await page.screenshot({ path: process.env.KITKEEPER_EVIDENCE + "/" + name + ".png", animations: "disabled" });
}

test("The shared scan explains both agents before disabling and restores both choices", async ({ page }) => {
  await open(page);
  const settings = async () => {
    await button(page, "Settings").click();
    await page.getByRole("navigation", { name: "Settings sections" }).getByText("Agents").click();
  };
  const scan = page.getByRole("switch", { name: /^Claude Code/ });
  const options = agents(page).locator('option[value="claude"], option[value="desktop"]');
  await expect(options).toHaveCount(2);
  await settings();
  await expect(scan).toHaveAccessibleName("Claude Code and Desktop");
  await expect(scan).toHaveAccessibleDescription(/Claude Desktop.*hide both agents.*accounts/);
  await capture(page, "shared-scan");
  await scan.press("Space");
  await expect(scan).not.toBeChecked();
  await expect(scan).toBeEnabled();
  await button(page, "Library").click();
  await expect(options).toHaveCount(0);
  await settings();
  await scan.press("Space");
  await expect(scan).toBeChecked();
  await button(page, "Library").click();
  await expect(options).toHaveCount(2);
});

for (const agent of ["codex", "cursor"]) {
  test(agent + " Discover uses skill search and recovers in the same scope", async ({ page }) => {
    await open(page);
    await agents(page).selectOption(agent);
    await button(page, "Discover").click();
    const search = page.getByRole("searchbox");
    await expect(search).toHaveAttribute("placeholder", "Search skills in other folders");
    const heading = page.getByRole("heading", { name: /Skills in other folders/ });
    await expect(heading).toHaveText(/· [1-9]/);
    const before = await heading.textContent();
    await search.fill("zzzz-no-such-skill");
    await expect(page.getByText("No skills match your search.")).toBeVisible();
    await capture(page, agent + "-empty-search");
    await page.getByText("Clear search", { exact: true }).press("Enter");
    await expect(search).toHaveValue("");
    await expect(search).toBeFocused();
    await expect(heading).toHaveText(before!);
    await expect(agents(page)).toHaveValue(agent);
  });
}

test("Server details and switching to the matching test are passive and keyboard accessible", async ({ page }) => {
  await open(page);
  await agents(page).selectOption("desktop");
  await button(page, "Integrations").click();
  const row = (name: string) => page.getByRole("region", { name: "Integrations" }).getByRole("listitem")
    .filter({ has: page.getByText(name, { exact: true }) });
  const local = row("desktop-files");
  await local.locator("summary").press("Enter");
  await expect(local.locator("details")).toContainText("claude_desktop_config.json");
  await expect(local.getByText("Configuration only", { exact: false })).toBeVisible();
  await expect(local.getByRole("button")).toHaveCount(0);
  const tracker = row("tracker");
  await tracker.locator("summary").press("Space");
  await expect(tracker.getByText(/D:\/work\/shop/)).toBeVisible();
  await expect(tracker.locator("details")).toContainText("tracker.example.com · SSE");
  await tracker.getByRole("button", { name: "View in Claude Code" }).focus();
  await capture(page, "server-details");
  await page.keyboard.press("Enter");
  await expect(agents(page)).toHaveValue("claude");
  await expect(page.getByRole("searchbox")).toHaveValue("tracker");
  await expect(page.getByRole("searchbox")).toBeFocused();
  await expect(tracker.getByRole("button", { name: "Test connection to tracker" })).toBeVisible();
  await agents(page).selectOption("codex");
  await row("rea").locator("summary").press("Enter");
  await expect(row("rea").locator("details")).toContainText("Test Codex servers");
  expect(await page.evaluate(() => (window as Window & { mcpCalls: string[] }).mcpCalls)).toEqual([]);
});

test("Retry recovers a failed index and clears its warning", async ({ page }) => {
  await open(page, "usage-retry");
  await button(page, "Clean Up").click();
  await expect(page.getByText(/Unable to open index/)).toBeVisible();
  await expect(page.getByText("Unused skills", { exact: true })).toHaveCount(0);
  await capture(page, "index-recovery");
  await button(page, "Retry indexing").press("Enter");
  await expect(page.getByText(/Unable to open index/)).toHaveCount(0);
  await button(page, "Settings").click();
  await expect(page.getByRole("group", { name: "Usage settings" })).toContainText("1,007 transcript files");
});

test("Repeated failure links to the index settings and respects pause", async ({ page }) => {
  await open(page, "usage-error");
  await button(page, "Clean Up").click();
  await button(page, "Retry indexing").click();
  await expect(button(page, "Retry indexing")).toBeVisible();
  await expect(page.getByText(/Unable to open index/)).toHaveCount(1);
  await button(page, "Usage settings").press("Enter");
  const index = page.getByRole("group", { name: "Usage settings" });
  await expect(index).toBeFocused();
  await expect(index).toBeInViewport();
  await page.getByRole("switch", { name: "Pause usage indexing" }).click();
  await button(page, "Clean Up").click();
  await expect(page.getByText("Usage indexing paused")).toBeVisible();
  await expect(button(page, "Retry indexing")).toHaveCount(0);
  await expect(page.getByText("Unused skills", { exact: true })).toHaveCount(0);
});

test("Focusing a partially scrolled agent button clears the sticky header", async ({ page }) => {
  await open(page);
  const grid = page.getByRole("grid");
  const mark = grid.locator("#row-docs button[aria-pressed]").first();
  await grid.press("Tab");
  // Leave just the bottom of the target below the header, as after a manual scroll.
  await mark.evaluate((el) => {
    const scroller = el.closest('[role="grid"]')!.firstElementChild!;
    const header = scroller.querySelector('[role="columnheader"]')!.parentElement!;
    scroller.scrollTop += el.getBoundingClientRect().top - header.getBoundingClientRect().bottom + 16;
  });
  const hit = () => mark.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.left + 4, r.top + 2));
  });
  expect(await hit()).toBe(false);
  await mark.focus();
  await expect(mark).toBeFocused();
  await expect.poll(hit).toBe(true);
  await capture(page, "agent-header");
});

for (const compactRows of [false, true]) {
  test("Four agent buttons keep their full targets and focus names, compact=" + compactRows, async ({ page }) => {
    await page.addInitScript((compactRows) => localStorage.setItem("skillshelf.prefs.v1", JSON.stringify({ compactRows })), compactRows);
    await open(page);
    await agents(page).selectOption("codex");
    const grid = page.getByRole("grid");
    const row = grid.getByRole("row").filter({ has: page.getByText("docs", { exact: true }) }).first();
    const targets = row.getByRole("button", { name: /^Show .* in Library/ });
    await expect(targets).toHaveCount(4);
    if (compactRows) await capture(page, "agent-targets");
    await page.keyboard.press("Tab");
    for (const target of await targets.all()) {
      await target.focus();
      const name = (await target.getAttribute("aria-label"))!.split(" in Library")[0].slice(5);
      await expect(target.getByText(name, { exact: true })).toBeVisible();
      expect(await target.evaluate((el) => {
        const { width, height, left, right, top, bottom } = el.getBoundingClientRect();
        return width >= 24 && height >= 24 && [left + 2, right - 2].every((x) =>
          [top + 2, bottom - 2].every((y) => el.contains(document.elementFromPoint(x, y))));
      })).toBe(true);
    }
    expect(await grid.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await capture(page, compactRows ? "agent-compact" : "agent-normal");
  });
}
