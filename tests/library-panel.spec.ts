import { test, expect } from "@playwright/test";

for (const tab of ["Activity", "Log"]) test(tab + " keeps the active row visible during keyboard selection", async ({page}) => {
  await page.setViewportSize({width:960, height:600});
  await page.goto("/?case=desktop");
  await expect(page.getByText("Checked just now")).toBeVisible();
  const grid = page.getByRole("grid");
  const panel = page.getByRole("region", { name:"Activity and log" });
  const visible = async () => {
    const id = await grid.getAttribute("aria-activedescendant");
    expect(id).toBeTruthy();
    const row = page.locator("#" + id);
    await expect(row).toBeInViewport({ratio:0.99});
    await expect.poll(() => row.evaluate(el => {
      const r = el.getBoundingClientRect();
      return [r.top+2, r.bottom-2].every(y => el.contains(document.elementFromPoint(r.left+80,y)));
    })).toBe(true);
  };
  await grid.press("End");
  await visible();
  if (tab === "Log") await panel.getByRole("tab", {name:/Log/}).click();
  else await page.keyboard.press("Control+j");
  await expect(panel.getByRole("tabpanel")).toBeVisible();
  await grid.focus();
  await visible();
  for (const key of ["Home", "PageDown", "ArrowDown", "End", "Space"]) {
    await grid.press(key);
    await visible();
  }
  await expect(page.getByText("1 selected", {exact:true})).toBeVisible();
  await panel.getByRole("separator").press("End");
  await grid.focus();
  await visible();
  if (process.env.KITKEEPER_EVIDENCE) await page.screenshot({
    path: process.env.KITKEEPER_EVIDENCE + "/library-" + tab + ".png",animations:"disabled",
  });
  await page.setViewportSize({width:1360,height:860});
  await grid.press("Home");
  await visible();
  await grid.press("End");
  await page.setViewportSize({width:960,height:600});
  await visible();
});
