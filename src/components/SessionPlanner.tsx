import { AgentIcon } from "./AgentIcon";
import { ChevronRight, Gauge, Trash2, Undo2 } from "lucide-react";
import { useState } from "react";
import { useT } from "../i18n";
import { projectKey } from "../lib/inventory";
import { cx } from "../lib/cx";
import { editable, estimate, profiles, receipts, sameScan, sessionItems, storeProfiles, target, undoable, type Profile, type Target } from "../lib/profiles";
import { useStore, useBusyIds } from "../store";
import { Button, card, IconButton, Switch } from "./ui";

const field = "h-8 min-w-0 rounded-md border border-border-strong bg-surface px-2 text-xs text-fg";
const defaultBudget = 2000;

export function SessionPlanner({ project }: { project: string }) {
  const t = useT();
  const raw = useStore((s) => s.raw);
  const items = sessionItems(raw, project);
  const jobs = useStore((s) => s.jobs);
  const canApply = useStore((s) => s.settings.presetWrites);
  const busy = useStore((s) => s.busy !== "idle" || s.previewing);
  const queued = useBusyIds();
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(() => profiles(project));
  const [selected, setSelected] = useState("");
  const [name, setName] = useState("");
  const [targets, setTargets] = useState<Target[]>([]);
  const [keep, setKeep] = useState<string[]>([]);
  const [budget, setBudget] = useState(String(defaultBudget));
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const model = estimate(items, targets, keep, project);
  const undo = undoable(receipts.get(projectKey(project)), jobs, items, project);
  const editableRows = model.rows.filter((r) => r.editableHere);
  const locked = busy || queued.size > 0 || checking;
  const conflict = !!model.missing.length;
  const validBudget = !!budget && Number.isSafeInteger(Number(budget)) && Number(budget) >= 0;
  // Compare the preview with its starting point, not the number of pending writes.
  // A saved profile can differ from the installed switches without having edits.
  const baseline = saved.find((p) => p.name === selected);
  const original = new Map(baseline?.targets.map((x) => [x.id, x]));
  const originalKeep = new Set(baseline?.keep);
  const dirty = !!name || budget !== String(baseline?.budget ?? defaultBudget) ||
    keep.length !== originalKeep.size || keep.some((id) => !originalKeep.has(id)) ||
    editableRows.some(({ item, draft, on, locked: protectedItem }) => {
      if (protectedItem) return false;
      // A stale target falls back to the installed switch in the estimate. Only edits change the draft.
      const initial = original.get(item.id);
      if (draft && initial) return draft.revision !== initial.revision || draft.enabled !== initial.enabled;
      return (draft?.enabled ?? on) !== (initial?.enabled ?? on);
    });
  const select = (profile?: Profile) => {
    setError("");
    setSelected(profile?.name ?? "");
    setTargets(profile?.targets ?? []);
    setKeep(profile?.keep ?? []);
    setName("");
    setBudget(String(profile?.budget ?? defaultBudget));
  };
  const save = (list: Profile[], profile?: Profile) => {
    try { storeProfiles(project, list); setSaved(list); select(profile); }
    catch { setError(t("profile.write")); }
  };
  const saveDraft = () => {
    const profile: Profile = { name: name.trim(), budget: Number(budget), keep,
      targets: editableRows.map(({item, next}) => ({ ...target(item), enabled: next })) };
    save([...saved, profile], profile);
  };
  const review = async (reverse: boolean) => {
    setChecking(true);
    setError("");
    try {
      const previous = useStore.getState();
      const requests = reverse ? undo : model.requests;
      await previous.refresh({ check: false });
      const fresh = useStore.getState();
      if (fresh.scope.agent !== "claude" || fresh.scope.project !== previous.scope.project || fresh.screen !== "cleanup") return;
      const next = sessionItems(fresh.raw, project);
      if (fresh.raw === previous.raw || !sameScan(items, next) || fresh.busy !== "idle" ||
          requests.some((r) => !next.some((i) => i.id === r.itemId && editable(i, project) && i.enabled === r.expectedEnabled))) {
        setError(t("profile.conflict"));
        return;
      }
      const before = next.filter((i) => requests.some((r) => r.itemId === i.id)).map(target);
      await fresh.run(requests, (submitted) => {
        select();
        if (!reverse) receipts.set(projectKey(project), { before, submitted });
      });
    } finally { setChecking(false); }
  };
  const exceeds = validBudget && model.after > Number(budget);
  const count = (n: number) => "≈ " + n.toLocaleString();
  return <section className={cx(card, "shrink-0")} aria-label={t("profile.title")}>
    <button className="flex w-full items-center gap-2 px-4 py-3 text-left hover:bg-surface-hover" aria-expanded={open}
      onClick={() => setOpen(!open)}>
      <Gauge aria-hidden className="size-4 text-accent" />
      <span className="text-sm font-semibold">{t("profile.title")}</span>
      <span title={project || undefined} className="min-w-0 flex-1 truncate text-xs text-muted"><AgentIcon agent="claude" className="mr-1 size-4" /> Claude Code · {project || t("agents.global")}</span>
      <span className="text-xs tabular-nums text-muted">{t("overview.perSession", { tokens: model.before.toLocaleString() })}</span>
      <ChevronRight aria-hidden className={cx("size-4", open && "rotate-90")} />
    </button>
    {open && <div className="space-y-3 border-t border-border p-4">
      <p className="text-xs text-muted">{t("profile.help")} {!project && t("profile.global")}</p>
      <div className="grid grid-cols-3 gap-4 rounded-lg bg-surface-2 p-3 text-xs text-muted">
        <div>{t("profile.now")}<p className="mt-1 text-xl font-semibold tabular-nums text-fg">{count(model.before)}</p></div>
        <div>{t("profile.after")}<p className={cx("mt-1 text-xl font-semibold tabular-nums", exceeds ? "text-warn" : "text-accent")}>{count(model.after)}</p></div>
        <label>{t("profile.budget")}
          <input className={cx(field, "mt-1 block w-full max-w-40")} type="number" min="0" value={budget}
            onChange={(e) => setBudget(e.target.value)} />
        </label>
        <div className="col-span-3 -mt-1">
          <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-border"><div className={cx("h-full", exceeds ? "bg-warn" : "bg-accent")}
            style={{ width: Math.min(100, model.after * 100 / Math.max(1, Number(budget) || 1)) + "%" }} /></div>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <span>{t("agents.global")} {count(model.global)}</span><span>{t("source.project")} {count(model.local)}</span>
            <span>{t("profile.unknown")} · {model.unknown} → {model.projectedUnknown}</span>
            <span>{t("profile.protected")} · {model.rows.filter((r) => r.locked).length}</span>
            {exceeds && <strong className="text-warn">{t("profile.over")}</strong>}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select className={cx(field,"max-w-56")} aria-label={t("profile.saved")} value={selected} onChange={(e) => select(saved.find((p) => p.name === e.target.value))}>
          <option value="">{t("profile.current")}</option>
          {saved.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
        </select>
        {selected && <IconButton label={t("common.remove", {name:selected})} disabled={dirty || locked} onClick={() => save(saved.filter((p) => p.name !== selected))}><Trash2 className="size-4" /></IconButton>}
        <input className={cx(field, "flex-1")} value={name} maxLength={60} placeholder={t("profile.name")} aria-label={t("profile.name")} onChange={(e) => setName(e.target.value)} />
        <Button size="sm" disabled={!validBudget || !name.trim() || saved.some((p) => p.name === name.trim()) || conflict || !editableRows.length}
          onClick={saveDraft}>{t("profile.save")}</Button>
      </div>
      <div className="max-h-60 divide-y divide-border overflow-auto">
        {editableRows.map(({item, on, next, locked: protectedItem}) => <div key={item.id} className="flex items-start gap-3 py-2 text-xs">
          <Switch label={t("cleanup.enabled", {name:item.name})} checked={next} disabled={locked || protectedItem} onChange={() => {
            setTargets([...targets.filter((x) => x.id !== item.id), {...target(item), enabled: !next}]);
          }} />
          <div className="min-w-0 flex-1">
            <p className="break-all font-semibold">{item.name} <span className="font-normal text-muted">· {item.scope === "user" ? t("agents.global") : item.scope === "local" ? t("mcp.scope.local") : t("source.project")}</span></p>
            {on && !next && <p className="mt-1 break-words text-warn">{t("profile.lost")} · {item.children.map((c) => c.name).join(", ") || item.name}</p>}
          </div>
          <span className="tabular-nums text-muted">{item.cost ? count(item.cost.total) : t("profile.unknown")}</span>
          <label className="flex items-center gap-1"><input type="checkbox" checked={protectedItem} disabled={locked}
            onChange={() => {
              setTargets(targets.filter((x) => x.id !== item.id));
              setKeep(protectedItem ? keep.filter((id) => id !== item.id) : [...keep,item.id]);
            }} />{t("profile.keep")}</label>
        </div>)}
      </div>
      {model.rows.length > editableRows.length && <details className="text-xs text-muted">
        <summary className="cursor-pointer">{t("profile.more")} · {model.rows.length - editableRows.length}</summary>
        <ul className="mt-2 max-h-40 overflow-y-auto">{model.rows.filter((r) => !r.editableHere).map(({item,on}) =>
          <li key={item.id} className="py-1 break-all">{item.name} · {item.meta.Project || t("agents.global")} · {!on ? t("cleanup.off") : item.cost ? count(item.cost.total) : t("profile.unknown")}</li>)}</ul>
      </details>}
      {(error || conflict) && <p role="alert" className="text-xs text-warn">{error || t("profile.conflict")}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <div role="status" className="mr-auto min-w-48 flex-1 text-xs text-muted">
          {dirty && <strong className="block text-warn">{t("profile.unsaved")}</strong>}
          {(dirty || selected) && t("profile.resetHint", { budget: defaultBudget })}
        </div>
        {!canApply && <span className="mr-auto text-xs text-muted">{t("beta.locked")} · {t("beta.preset")}</span>}
        {canApply && !!undo.length && <Button size="sm" disabled={locked} onClick={() => void review(true)}><Undo2 className="size-4" />{t("profile.undo")} · {undo.length}</Button>}
        <Button size="sm" disabled={locked || !(dirty || selected || conflict || error)} onClick={() => select()}>{t("profile.reset")}</Button>
        <Button variant="primary" size="sm" disabled={!canApply || locked || !model.requests.length || conflict} onClick={() => void review(false)}>
          {t("profile.change")} · {model.requests.length}
        </Button>
      </div>
    </div>}
  </section>;
}
