import { expect, test, type Page } from "@playwright/test";

async function open(page: Page, scenario = "normal") {
  await page.goto("/?case=" + scenario);
  await expect(page.getByText("Checked just now")).toBeAttached();
}

async function capture(page: Page, name: string) {
  if (process.env.KITKEEPER_EVIDENCE)
    await page.screenshot({ path: process.env.KITKEEPER_EVIDENCE + "/" + name + ".png", animations: "disabled" });
}

test("Library and update review", async ({ page }) => {
  await open(page);
  await page.getByText("atlas-engineering-workflows", { exact: true }).first().click();
  await expect(page.getByRole("complementary")).toBeVisible();
  await page.getByText("CHANGELOG.md", { exact: false }).first().waitFor();
  await capture(page, "library");
  await page.getByRole("button", { name: "Review 12 updates" }).click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByText("Look up changes")).toHaveCount(2);
  await expect(modal.getByText("Try again")).toBeVisible();
  await expect(modal.getByRole("button", { name: "Update 8 of 12" })).toBeEnabled();
  await capture(page, "review");
  await modal.getByText("Cancel").click();
  const part = page.getByText("review-branch", { exact: true });
  await part.scrollIntoViewIfNeeded();
  await expect(part).toBeVisible();
  await capture(page, "context-cost");
  await part.locator("..").focus();
  await expect(page.getByText("atlas-engineering-workflows:review-branch", { exact: true })).toBeVisible();
});

const requests = (page: Page) => page.evaluate(() =>
  (window as Window & { fixtureRequests: { itemId: string }[] }).fixtureRequests.map((r) => r.itemId));
const grid = (page: Page) => page.getByRole("grid");
const nav = (page: Page, name: string) => page.getByText(name, { exact: true }).first().click();

test("Library search drops hidden actions and selections, even from Settings", async ({ page }) => {
  await open(page);
  const plugin = grid(page).getByText("atlas-engineering-workflows", { exact: true });
  await plugin.click();
  await expect(page.getByRole("complementary")).toBeVisible();
  await grid(page).press("Control+a");
  await expect(page.getByText("18 selected")).toBeVisible();
  await nav(page, "Settings");
  await page.getByRole("button", { name: /Search Library/ }).click();
  const search = page.getByRole("searchbox", { name: "Search" });
  await expect(search).toBeFocused();
  await search.fill("theme");
  await expect(page.getByRole("complementary")).toHaveCount(0);
  await expect(grid(page).getByText("theme", { exact: true })).toBeVisible();
  await search.clear();
  await expect(plugin).toBeVisible();
  await expect(page.getByText("1 selected", { exact: true })).toBeVisible();
  await expect(page.getByRole("complementary")).toHaveCount(0);
  await nav(page, "Discover");
  await page.getByPlaceholder("Search plugins to install…").fill("api-docs");
  await nav(page, "Integrations");
  await page.getByPlaceholder("Search integrations…").fill("figma");
  await nav(page, "Library");
  await expect(search).toHaveValue("");
  expect(await requests(page)).toEqual([]);
});

for (const language of ["de", "ja"]) for (const filterPlacement of ["top", "side"]) {
  test("Responsive Library " + language + " " + filterPlacement, async ({ page }) => {
    await page.addInitScript((prefs) => localStorage.setItem("skillshelf.prefs.v1", JSON.stringify(prefs)), { language, filterPlacement });
    await page.goto("/?case=normal");
    const fits = () => expect.poll(() => grid(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    const plugin = grid(page).getByText("atlas-engineering-workflows", { exact: true });
    await expect(grid(page).getByRole("columnheader")).toHaveCount(filterPlacement === "top" ? 9 : 7);
    await plugin.click();
    const details = page.getByRole("complementary", { name: /atlas-engineering-workflows/ });
    await expect(details).toBeVisible();
    await fits();
    await page.setViewportSize({ width: 960, height: 600 });
    await expect(details).toBeFocused();
    await expect(details.evaluate((el) => el.scrollWidth <= el.clientWidth)).resolves.toBeTruthy();
    await page.keyboard.press("Escape");
    await expect(grid(page)).toBeFocused();
    await fits();
    await expect(grid(page).getByText("87", { exact: true }).first()).toBeAttached();
    await capture(page, "narrow-" + language + "-" + filterPlacement);
    await page.keyboard.press("Enter");
    await expect(details).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(grid(page)).toBeFocused();
    await expect(plugin).toBeInViewport();
    await page.setViewportSize({ width: 1360, height: 860 });
    await expect(grid(page).getByRole("columnheader")).toHaveCount(filterPlacement === "top" ? 9 : 7);
  });
}

test("Review requires a deliberate choice, handles retries and keeps exclusions", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Review 12 updates" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("button", { name: "Update 8 of 12" })).toBeEnabled();
  expect(await requests(page)).toEqual([]);
  const row = (name: string) => dialog.getByRole("checkbox", { name: "Update " + name, exact: true });
  for (const name of ["branch-audit", "changelog", "notes", "release"]) await expect(row(name)).not.toBeChecked();
  await row("docs").uncheck();
  await dialog.getByText("Try again").click();
  await expect(row("branch-audit")).toBeChecked();
  await dialog.getByText("Look up changes").first().click();
  await expect(row("notes")).toBeChecked();
  await expect(row("docs")).not.toBeChecked();
  await row("changelog").check();
  await dialog.getByRole("button", { name: "Update 10 of 12" }).click();
  await expect(dialog.getByRole("heading", { name: "Review changes" })).toBeFocused();
  expect(await requests(page)).toEqual([]);
  await dialog.getByText("Apply 10 updates").click();
  expect(await requests(page)).toEqual(["atlas-engineering-workflows", "branch-audit", "changelog", "editor", "format", "graphs", "icons", "lint", "metrics", "notes"]);
});

test("Manual updates and failed checks are separate from automatic updates", async ({ page }) => {
  await open(page, "mixed");
  await page.getByText("Manual updates · 1").click();
  await expect(page.getByRole("complementary").getByRole("heading", { name: "manual", exact: true })).toBeVisible();
  await page.getByText("Unverified · 1").click();
  await expect(grid(page).getByText("offline", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Review 1 update" }).click();
  await expect(page.getByRole("dialog").getByRole("checkbox")).toHaveCount(1);
  await page.getByRole("button", { name: "Cancel" }).click();
  await open(page, "failed");
  await nav(page, "Overview");
  await expect(page.getByText("Unverified · 1").first()).toBeVisible();
  await expect(page.getByText("Everything is up to date")).toHaveCount(0);
  expect(await requests(page)).toEqual([]);
});

for (const scenario of ["normal", "refresh-error"]) {
  test("Install review expires on refresh and gates failures · " + scenario, async ({ page }) => {
    await open(page, scenario);
    await nav(page, "Discover");
    const dialog = page.getByRole("dialog");
    const install = dialog.getByRole("button", { name: "Install", exact: true });
    for (let attempt = 0; attempt < 2; attempt++) {
      await page.getByRole("button", { name: "Install api-docs" }).click();
      await expect(install).toBeDisabled();
      await expect(install).toBeEnabled();
      await dialog.getByText("Cancel").click();
      if (attempt === 0) {
        await page.getByRole("button", { name: "Check updates" }).click();
        if (scenario === "refresh-error") await expect(page.getByText("Refresh failed")).toBeVisible();
      }
    }
    await page.getByRole("button", { name: "Install secret-scan" }).click();
    await expect(dialog.getByText("Install without verifying contents")).toBeVisible();
    await expect(install).toBeDisabled();
    await dialog.getByRole("checkbox").check();
    await expect(install).toBeEnabled();
    await dialog.getByText("Cancel").click();
    expect(await requests(page)).toEqual([]);
  });
}

for (const scenario of ["empty", "partial", "usage-error"]) {
  test("Cleanup with " + scenario + " history", async ({ page }) => {
    await open(page, scenario);
    await nav(page, "Clean Up");
    await expect(page.getByText(scenario === "partial" ? /Limited history/ : "Usage history unavailable")).toBeVisible();
    await expect(page.getByText("Skills · No observed use", { exact: true })).toHaveCount(0);
    if (scenario === "partial") await capture(page, "partial-history");
  });
}

test("Local usage indexing can be paused, cleared and rebuilt", async ({ page }) => {
  await open(page);
  await nav(page, "Settings");
  const pause = page.getByRole("switch", { name: "Pause usage indexing" });
  await pause.click();
  await expect(page.getByText("Usage indexing paused")).toBeVisible();
  const rebuild = page.getByText("Rebuild index");
  await expect(rebuild).toBeDisabled();
  await page.getByText("Clear index").click();
  await expect(page.getByText(/transcript files/)).toHaveCount(0);
  await pause.click();
  await rebuild.click();
  await expect(page.getByText(/transcript files/)).toBeVisible();
});

for (const scenario of ["variant", "identical"]) {
  test("Comparing plugin copy · " + scenario, async ({ page }) => {
    await open(page, scenario);
    await page.getByRole("searchbox", { name: "Search" }).fill("palette");
    await grid(page).getByText("palette", { exact: true }).click();
    const remove = page.getByText("Uninstall this copy");
    await expect(remove).toHaveCount(0);
    await page.getByText("Compare files").click();
    if (scenario === "identical") {
      await remove.click();
      await expect(page.getByRole("dialog")).toBeVisible();
    } else {
      await expect(page.getByRole("complementary").getByText(/Different copies/)).toBeVisible();
      await expect(remove).toHaveCount(0);
      await expect(grid(page).getByText("87", { exact: true })).toBeVisible();
      await capture(page, "different-scripts");
    }
    expect(await requests(page)).toEqual([]);
  });
}
