import { useRef, useState } from "react";
import { api, errorText } from "../api";
import { useT } from "../i18n";
import { clients, projects } from "../lib/inventory";
import { agents, setup, compareSetup, parseSetup, type Setup } from "../lib/portable";
import { isActive, useStore } from "../store";
import type { Preview, Settings } from "../types";
import { PreviewDialog } from "./Operations";
import { Button, Modal } from "./ui";

export function Portable() {
  const t = useT();
  const raw = useStore((s) => s.raw);
  const inventory = useStore((s) => s.inventory);
  const settings = useStore((s) => s.settings);
  const scope = useStore((s) => s.scope);
  const busy = useStore((s) => s.busy !== "idle" || !s.scannedAt || s.previewing || Object.values(s.jobs).some(isActive));
  const file = useRef<HTMLInputElement>(null);
  const [incoming, setIncoming] = useState<Setup>();
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{ plan: Preview; before: Settings }>();
  const current = setup(raw, inventory, settings);
  const labels = [...new Set(incoming?.entries.flatMap((e) => e.project ? [e.project] : []))];
  const diff = incoming && compareSetup(incoming, current, mapping);
  const changes = agents.filter((a) => incoming && incoming.excluded.includes(a) !== current.manifest.excluded.includes(a));
  const localProjects = projects(raw, inventory, settings);
  const exportFile = async () => {
    setError("");
    try { await api.exportSetup(JSON.stringify(current.manifest, null, 2)); }
    catch (e) { setError(errorText(e)); }
  };
  const load = async (f: File) => {
    setError("");
    try {
      if (f.size > 2_000_000) throw Error();
      const data = parseSetup(await f.text());
      setMapping({});
      setIncoming(data);
    } catch { setError(t("portable.invalid")); }
  };
  const preferences = () => {
    if (!incoming) return;
    setPreview({ before: settings, plan: { id: 0, rows: changes.map((a) => {
      const on = !incoming.excluded.includes(a);
      return { id: a, name: clients[a], action: on ? "enable" : "disable", scope: "global", path: null,
        clients: [a], version: String(!on), next: String(on), effect: "scan", deleteData: false };
    }) } });
  };
  const apply = async () => {
    if (!preview || !incoming) return;
    setPreview(undefined);
    const store = useStore.getState();
    if (preview.before !== store.settings) return;
    try { await store.saveSettings({ ...store.settings, excludedAgents: agents.filter((a) => incoming.excluded.includes(a)) }); }
    catch (e) { setIncoming(undefined); setError(errorText(e)); }
  };
  const canToggle = !!settings.presetWrites && scope.agent === "claude" && !current.manifest.excluded.includes("claude");
  return <div className="space-y-3 py-4">
    <h3 className="text-sm font-semibold">{t("portable.title")}</h3>
    <p className="text-xs text-muted">{t("portable.help")}</p>
    <div className="flex flex-wrap gap-2">
      <Button size="sm" disabled={busy} onClick={() => void exportFile()}>{t("portable.export")}</Button>
      <Button size="sm" disabled={busy} onClick={() => file.current?.click()}>{t("portable.import")}</Button>
      <input type="file" hidden ref={file} aria-label={t("portable.import")} accept=".json,application/json"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void load(f); }} />
    </div>
    {error && <p className="break-all text-xs text-danger" role="alert">{error}</p>}
    {preview ? <PreviewDialog plan={preview.plan} onClose={() => setPreview(undefined)} onApply={() => void apply()} /> :
      incoming && diff && <Modal wide focusTitle title={t("portable.title")} onClose={() => setIncoming(undefined)}
        footer={<>
          <Button onClick={() => setIncoming(undefined)}>{t("common.close")}</Button>
          {!!changes.length && <Button disabled={busy} onClick={preferences}>{t("portable.scans")} · {changes.length}</Button>}
          {!!diff.requests.length && canToggle && <Button variant="primary" disabled={busy} onClick={() => {
            setIncoming(undefined);
            void useStore.getState().run(diff.requests);
          }}>{t("portable.restore")} · {diff.requests.length}</Button>}
        </>}>
        <p className="mb-4 text-xs text-muted">{t("portable.help")}</p>
        {!!labels.length && <fieldset className="mb-4 space-y-2">
          <legend className="mb-2 text-sm font-medium">{t("portable.map")}</legend>
          {labels.map((label) => <label key={label} className="flex items-center gap-3 text-xs">
            {label}
            <select value={mapping[label] ?? ""} className="min-w-0 flex-1 rounded-md border border-border bg-surface p-1.5"
              onChange={(e) => setMapping({ ...mapping, [label]: e.target.value })}>
              <option value="">{t("portable.skip")}</option>
              {localProjects.map((path) => <option key={path} disabled={mapping[label] !== path && Object.values(mapping).includes(path)}>{path}</option>)}
            </select>
          </label>)}
        </fieldset>}
        {!!diff.requests.length && !settings.presetWrites && <p className="mb-2 text-xs text-muted">{t("beta.locked")} · {t("beta.preset")}</p>}
        {changes.map((a) => <p key={a} className="mb-2 text-sm text-accent">{clients[a]} · {t("portable.scans")} · {t(incoming.excluded.includes(a) ? "queue.action.disable" : "queue.action.enable")}</p>)}
        {!changes.length && (!canToggle || !diff.requests.length) && <p className="mb-3 text-sm">{t("portable.noChanges")}</p>}
        <ol className="divide-y divide-border">
          {incoming.entries.map((e, i) => {
            const result = diff.changes[i];
            const toggle = result === "enable" || result === "disable";
            return <li key={i} className="flex items-center justify-between gap-4 py-2 text-xs">
              <div className="min-w-0 break-all"><strong>{e.name}</strong> · {clients[e.agent]}
                <p className="mt-1 text-muted">{[e.project || e.scope, e.origin ?? e.source, e.version].filter(Boolean).join(" · ")}</p>
              </div>
              <span className={result === "match" ? "text-muted" : "text-warn"}>
                {toggle ? (canToggle ? t(`queue.action.${result}`) : t("portable.manual")) : t(`portable.${result}`)}
              </span>
            </li>;
          })}
        </ol>
      </Modal>}
  </div>;
}
