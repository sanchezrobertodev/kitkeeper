import { AgentIcon } from "./AgentIcon";
import { useEffect, useState } from "react";
import { GitBranch, Undo2 } from "lucide-react";
import { api, errorText } from "../api";
import { useT } from "../i18n";
import { canConfigureCodex, clients } from "../lib/inventory";
import { useStore } from "../store";
import type { Binding, Operation, Preview, SkillCandidate } from "../types";
import { Button, Modal } from "./ui";

export function PreviewDialog({ plan, onApply, onClose }: { plan: Preview; onApply?: () => void; onClose?: () => void }) {
  const t = useT();
  const close = onClose ?? (() => useStore.getState().confirm(null));
  return <Modal wide focusTitle onClose={close} title={t("plan.title")} footer={<>
    <Button onClick={close}>{t("common.cancel")}</Button>
    <Button variant="primary" onClick={onApply ?? (() => void useStore.getState().applyPlan(plan))}>{t("plan.apply")}</Button>
  </>}>
    <PreviewRows plan={plan} />
  </Modal>;
}

export function PreviewRows({ plan, warnings }: { plan: Preview; warnings?: ReadonlyMap<string, string> }) {
  const t = useT();
  return (
    <ul className="divide-y divide-border text-[13px]">
      {plan.rows.map((r) => <li key={r.id} className="space-y-1.5 py-3 first:pt-0">
        <div className="flex items-start justify-between gap-4">
          <strong className="break-all">{r.name}</strong>
          <span className="shrink-0 text-accent">{t(`queue.action.${r.action}`)}</span>
        </div>
        {warnings?.has(r.id) && <p className="text-xs font-medium text-warn">{warnings.get(r.id)}</p>}
        <p className={r.clients.length > 1 ? "text-warn" : "text-muted"}>
          {r.clients.map((a) => <AgentIcon key={a} agent={a} className="mr-1.5 size-4" />)}
          {r.clients.map((a) => clients[a]).join(" · ")} · {r.scope === "global" ? t("agents.global") : r.scope}
        </p>
        {r.path && <code className="block break-all text-xs">{r.path}</code>}
        {(r.version || r.next) && <p className="break-all font-mono text-xs">{r.version ?? "—"} → {r.next ?? "—"}</p>}
        <p className="text-xs text-muted">{r.effect === "scan" ? t("portable.scans") : t(`plan.${r.effect}`)}</p>
        {(r.effect === "toggle" || r.effect === "undo") && r.clients.includes("codex") &&
          <p className="text-xs text-warn">{t("plan.codexRestart")}</p>}
        {r.archive && <p className="break-all text-xs text-muted">{t("plan.archive")} · {r.archive}</p>}
        {r.deleteData && <p className="text-xs text-danger">{t("plan.data")}</p>}
      </li>)}
    </ul>
  );
}

export function CodexControl({ binding }: { binding: Binding }) {
  const t = useT();
  const scanned = useStore((s) => s.scannedAt);
  const scope = useStore((s) => s.scope);
  const run = useStore((s) => s.run);
  const [undo, setUndo] = useState<string | null>(null);
  const writes = useStore((s) => s.settings.codexWrites);
  const available = scope.agent === "codex" && canConfigureCodex(binding);
  useEffect(() => {
    let current = true;
    if (available && writes) api.undoTarget().then((path) => { if (current) setUndo(path); }, () => setUndo(null));
    return () => { current = false; };
  }, [available, scanned, writes]);
  if (!available) return <p className="mt-1 text-muted">{t("tray.readOnly")}</p>;
  if (!writes) return <p className="mt-1 text-muted">{t("beta.locked")} · {t("beta.codex")}</p>;
  const disabled = binding.observation.result === "disabled";
  const toggle = (prefix: string) => void run([{ itemId: prefix + binding.path, action: disabled ? "enable" : "disable" }]);
  return <div className="mt-2 flex flex-wrap gap-2">
    <Button size="sm" onClick={() => toggle("codex:")}>{t(disabled ? "plan.enable" : "plan.disable")}</Button>
    {undo === binding.path && <Button size="sm" onClick={() => toggle("undo:")}><Undo2 className="size-3.5" />{t("plan.undoLabel")}</Button>}
  </div>;
}

export function FindSkills() {
  const t = useT();
  const agent = useStore((s) => s.scope.agent);
  const target = agent === "codex" || agent === "cursor" ? agent : "claude";
  const installs = useStore((s) => s.settings[target === "codex" ? "codexInstalls" : target === "cursor" ? "cursorInstalls" : "standaloneInstalls"]);
  const review = (skill: SkillCandidate) => {
    setShow(false);
    if (target !== agent) useStore.getState().setScope({agent: target, filter: "any"});
    const itemId = target === "claude" ? skill.id : skill.id.replace("standalone:", "standalone:" + target + ":");
    void run([{ itemId, action: "install" }]);
  };
  const [url, setUrl] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState("");
  const [items, setItems] = useState<SkillCandidate[]>([]);
  const run = useStore((s) => s.run);
  const load = async () => {
    setLoading(true); setFailure(""); setItems([]);
    try {
      const found = await api.standaloneSkills(url);
      setItems(found);
      if (!found.length) setFailure(t("plan.none"));
    } catch (e) { setFailure(errorText(e)); }
    finally { setLoading(false); }
  };
  return <>
    <Button size="sm" onClick={() => setShow(true)}><GitBranch className="size-3.5" />{t("plan.find")}</Button>
    {show && <Modal wide title={t("plan.find")} onClose={() => setShow(false)}>
      <p className="mb-2 text-sm font-medium"><AgentIcon agent={target} /> {clients[target]} · {target === "codex" ? "~/.agents/skills" : target === "cursor" ? "~/.cursor/skills" : t("agents.global")}</p>
      <p className="mb-3 text-sm text-muted">{t("plan.findHelp")}</p>
      <form className="mb-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); void load(); }}>
        <input type="url" aria-label="GitHub" required placeholder="https://github.com/owner/repo" value={url} disabled={loading}
          className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 text-sm"
          onChange={(e) => {setUrl(e.target.value); setItems([]); setFailure("");}} />
        <Button type="submit" disabled={loading || !url}>{t(loading ? "detail.loading" : "plan.inspect")}</Button>
      </form>
      {failure && <p role="alert" className="text-sm text-warn">{failure}</p>}
      {items.map((i) => <details key={i.id} open={items.length === 1} className="border-t border-border py-3">
        <summary className="cursor-pointer text-sm font-semibold">{i.name} · {i.revision.slice(0, 7)}</summary>
        <p className="my-2 break-all text-xs text-muted">{i.source}</p>
        <pre className="mb-3 max-h-60 overflow-auto rounded-lg bg-surface-2 p-3 text-xs whitespace-pre-wrap break-all">{i.content}</pre>
        {installs ? <Button onClick={() => review(i)}>{t("plan.title")}</Button>
          : <p className="text-xs text-muted">{t("beta.locked")} · {t(target === "codex" ? "beta.codexSkills" : target === "cursor" ? "beta.cursorSkills" : "beta.standalone")}</p>}
      </details>)}
    </Modal>}
  </>;
}

export function History() {
  const t = useT();
  const scanned = useStore((s) => s.scannedAt);
  const [entries, setEntries] = useState<Operation[]>([]);
  useEffect(() => { void api.operationHistory().then(setEntries); }, [scanned]);
  if (!entries.length) return null;
  return <details className="border-t border-border py-3 text-[13px]">
    <summary className="cursor-pointer">{t("plan.history")}</summary>
    {entries.slice(-30).reverse().map((e, index) => <div key={index} className="mt-3">
      <p>{t(`queue.action.${e.action}`)} · {e.name} · {t(`queue.state.${e.state}`)}</p>
      <p className="break-all text-xs text-muted">{new Date(e.at).toLocaleString()} · {e.path || e.scope}</p>
      {e.archive && <code className="block break-all text-xs text-muted">{e.archive}</code>}
    </div>)}
  </details>;
}
