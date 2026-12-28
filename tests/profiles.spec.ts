import { expect, test, type Page } from "@playwright/test";
import { fixtureItems } from "../src/dev/fixture";
import { editable, estimate, sessionItems, target, undoable } from "../src/lib/profiles";
import type { Job } from "../src/types";

const capture = async (page: Page, name: string) => {
  if (process.env.KITKEEPER_EVIDENCE)
    await page.screenshot({ path: process.env.KITKEEPER_EVIDENCE + "/" + name + ".png", animations: "disabled" });
};
const actions = (page: Page) => page.evaluate(() => (window as Window & { fixtureRequests: {itemId:string;action:string}[] }).fixtureRequests);
async function planner(page: Page, project = "*") {
  await page.goto("/?case=profiles");
  await expect(page.getByText("Checked just now")).toBeVisible();
  await page.getByText("Clean Up", {exact:true}).first().click();
  await page.getByRole("combobox", { name:"Project folders" }).selectOption(project);
  const area = page.getByRole("region", { name:"Session preview" });
  await area.getByRole("button", { name:/Session preview/ }).click();
  return area;
}

test("Global and project estimates use the same eligible items and respect Keep", () => {
  const items = fixtureItems("profiles");
  for (const project of ["", "alpha", "beta"]) {
    const eligible = sessionItems(items, project);
    const targets = eligible.filter((i) => editable(i, project)).map((i) => ({ ...target(i), enabled:false }));
    const m = estimate(eligible,targets,[],project);
    expect(m.before).toBe(m.global + m.local);
    expect(m.after).toBeGreaterThanOrEqual(0);
    expect(m.after).toBeLessThanOrEqual(m.before);
    expect(m.unknown).toBe(1);
    if (project === "alpha") expect(m.requests.map((r) => r.itemId)).toEqual(["team"]);
    if (project === "beta") expect(m.requests).toEqual([]);
    const kept = estimate(eligible,targets,targets.map((t) => t.id),project);
    expect(kept.after).toBe(kept.before);
    expect(kept.requests).toEqual([]);
  }
});

test("Undo covers successful unchanged targets only", () => {
  const item = fixtureItems("profiles").find((i) => i.id === "team")!;
  const receipt = { before: [target(item)], submitted:{team:4} };
  const success = { itemId:"team", jobId:4, action:"disable", state:"success" } as Job;
  const current = { ...item, enabled:false };
  expect(undoable(receipt,{4:success},[current],"alpha")).toHaveLength(1);
  for (const state of ["failed","cancelled","running"] as const)
    expect(undoable(receipt,{4:{...success,state}},[current],"alpha")).toEqual([]);
  for (const edited of [item, { ...current, version:"new" }, { ...current, path:"new" }])
    expect(undoable(receipt,{4:success},[edited],"alpha")).toEqual([]);
  expect(undoable(receipt,{4:success,5:{...success,jobId:5}},[current],"alpha")).toEqual([]);
});

test("Save two profiles, review, apply and undo a session", async ({page}) => {
  const area = await planner(page);
  const saved = area.getByRole("combobox", { name:"Saved profiles" });
  const toggle = area.getByRole("switch", {name:/atlas/});
  const save = async (name:string) => {
    await area.getByPlaceholder("Profile name").fill(name);
    await area.getByText("Save profile").click();
  };
  await area.getByLabel("Keep").check();
  await expect(toggle).toBeDisabled();
  await save("Full");
  await area.getByLabel("Keep").uncheck();
  await toggle.click();
  await area.getByLabel("Token budget").fill("980");
  await save("Focus");
  await saved.selectOption("Full");
  await expect(toggle).toBeDisabled();
  await saved.selectOption("Focus");
  await expect(area.getByText(/Unavailable after this change/)).toBeVisible();
  await capture(page, "session-preview");
  await area.getByText(/Review profile/).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("true → false")).toBeVisible();
  expect(await actions(page)).toEqual([]);
  await dialog.getByText("Apply changes").click();
  await area.getByText(/Undo profile changes/).click();
  await expect(dialog.getByText("false → true")).toBeVisible();
  await capture(page, "profile-undo");
  await dialog.getByText("Apply changes").click();
  await expect(toggle).toBeChecked();
  expect((await actions(page)).map((r) => r.action)).toEqual(["disable","enable"]);
});

test("A stale profile can be removed without applying it, while real edits protect it", async ({ page }) => {
  const area = await planner(page);
  const toggle = area.getByRole("switch", { name: /atlas/ });
  await toggle.click();
  await area.getByPlaceholder("Profile name").fill("Legacy");
  await area.getByText("Save profile").click();
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith("kitkeeper.profiles.v1.claude."))!;
    const saved = JSON.parse(localStorage.getItem(key)!);
    saved[0].targets[0].revision = "older plugin version";
    localStorage.setItem(key, JSON.stringify(saved));
  });
  await planner(page);
  const saved = area.getByRole("combobox", { name: "Saved profiles" });
  const remove = area.getByRole("button", { name: "Remove Legacy" });
  const unsaved = area.getByText("Unsaved changes");
  await saved.selectOption("Legacy");
  await expect(area.getByRole("alert")).toContainText("inventory changed");
  await expect(area.getByRole("button", { name: /Review profile/ })).toBeDisabled();
  await expect(toggle).toBeChecked();
  await expect(unsaved).toHaveCount(0);
  await expect(remove).toBeEnabled();

  // Re-selecting the old switch value for the new revision is an actual draft edit.
  await toggle.click();
  await expect(unsaved).toBeVisible();
  await expect(remove).toBeDisabled();
  await area.getByRole("button", { name: "Reset preview" }).click();
  await saved.selectOption("Legacy");
  await remove.click();
  await expect(saved.getByRole("option", { name: "Legacy" })).toHaveCount(0);
  await expect(toggle).toBeChecked();
  expect(await actions(page)).toEqual([]);
});

test("Scoped profile review rejects an outside edit and never switches a global plugin", async ({page}) => {
  const area = await planner(page,"alpha");
  await expect(area.getByRole("switch")).toHaveCount(1);
  await area.getByRole("switch",{name:/team-tools/}).click();
  await page.evaluate(() => localStorage.setItem("fixture-external","1"));
  await area.getByText(/Review profile/).click();
  await expect(area.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await actions(page)).toEqual([]);
});
test("Narrow project preview offers only the project switch and preserves the global state", async ({page}) => {
  await page.setViewportSize({width: 960, height: 680});
  const area = await planner(page,"alpha");
  await area.getByRole("switch", {name:/team-tools/}).click();
  await area.getByLabel("Token budget").fill("1000");
  await expect(area.getByText("Over budget")).toBeVisible();
  expect(await area.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await capture(page, "project-preview");
  await area.getByText(/Review profile/).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/Claude Code · alpha/)).toBeVisible();
  await dialog.getByText("Apply changes").click();
  await expect(area.getByText(/Undo profile changes/)).toBeEnabled();
  expect((await actions(page)).map((r) => r.itemId)).toEqual(["team"]);
  await page.getByRole("combobox", {name:"Project folders"}).selectOption("");
  await area.getByRole("button", {name:/Session preview/}).click();
  await expect(area.getByRole("switch",{name:/atlas/})).toBeChecked();
  await expect(area.getByText(/Undo profile changes/)).toHaveCount(0);
});
test("Project toggles require an exact normalized folder, excluding parent projects", () => {
  const plugin = fixtureItems("profiles").find((i) => i.id === "team")!;
  const selected = "C:\\Work\\Team\\";
  const item = { ...plugin, meta: { Project: "c:/work/TEAM" } };
  const parent = { ...item, id: "parent", meta: { Project: "C:/work" } };
  const scoped = sessionItems([item, parent], selected);
  expect(scoped).toHaveLength(2);
  expect(scoped.filter((i) => editable(i, selected))).toEqual([item]);
  expect(editable({ ...item, meta: { Project: "//host/share/Team" } }, "\\\\HOST\\share\\team")).toBe(true);
  expect(editable({ ...item, meta: { Project: "/work/Team" } }, "/work/team")).toBe(false);
  expect(editable(item, "C:/Work/Team/child")).toBe(false);
});
