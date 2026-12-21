import { PreviewDialog } from "./Operations";
import { ExternalLink, Gauge, LoaderCircle, Plus, PowerOff, ShieldCheck, Trash2, TriangleAlert } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, errorText } from "../api";
import { locale, tx, useT } from "../i18n";
import { cx } from "../lib/cx";
import { formatBytes, sourceLabel, uninstallEffect } from "../lib/format";
import { useStore } from "../store";
import type { CatalogEntry, Item, Job, McpServer } from "../types";
import { ChildGroups } from "./DetailPanel";
import { folderName, rowKey, sameServer } from "./McpServers";
import { ReviewSheet, RiskChip } from "./ReviewSheet";
import { AnthropicMark, Button, KindIcon, Modal } from "./ui";

/** The facts box's labels. */
const factLabel = "mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-muted uppercase";

/**
 * What a listed plugin would add, before `claude plugin install` runs: the facts first, then what it says about itself and
 * what it ships. A plugin whose files are on GitHub is read from there when the review opens, until the next catalog refresh.
 */
function InstallDialog({ entry }: { entry: CatalogEntry }) {
  const t = useT();
  const confirm = useStore((s) => s.confirm);
  const run = useStore((s) => s.run);
  const lookUpContents = useStore((s) => s.lookUpContents);
  const looked = useStore((s) => s.catalogLooked[entry.id]);
  const [error, setError] = useState<string | null>(null);
  const [lookup, setLookup] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const [accepted, setAccepted] = useState(false);
  const [more, setMore] = useState(false);
  const [long, setLong] = useState(false);
  const desc = useRef<HTMLParagraphElement>(null);
  const started = useRef(false);
  const close = () => confirm(null);
  const c = entry.contents ?? looked ?? null;
  const onGithub = !!entry.from?.startsWith("github.com/");
  const lookUp = () => {
    setAccepted(false);
    setLookup({ busy: true, error: null });
    lookUpContents(entry.id).then(
      () => setLookup({ busy: false, error: null }),
      (e) => setLookup({ busy: false, error: errorText(e) }),
    );
  };
  // Once, even when StrictMode runs effects twice.
  useEffect(() => {
    if (!c && onGithub && !started.current) {
      started.current = true;
      lookUp();
    }
  });
  useLayoutEffect(() => {
    const el = desc.current;
    if (el) setLong(el.scrollHeight > el.clientHeight + 1);
  }, []);
  const pending = lookup.busy || (!c && onGithub && !lookup.error);
  const needsConsent = !c || c.risks.length > 0;
  const runs = (c?.risks ?? []).filter((r) => r.kind !== "scripts");
  const scripts = c?.risks.find((r) => r.kind === "scripts");
  return (
    <Modal
      wide
      title={t("discover.installName", { name: entry.name })}
      onClose={close}
      footer={
        <>
          <p className="mr-auto self-center text-xs text-muted">{t("app.restartNeeded")}</p>
          <Button data-autofocus onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={pending || (needsConsent && !accepted)}
            onClick={() => {
              close();
              void run([{ itemId: entry.id, action: "install" }]);
            }}
          >
            <Plus aria-hidden className="size-4" />
            {t("discover.install")}
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        <span>
          {[t("discover.inMarketplace", { marketplace: entry.marketplace }), entry.author && t("discover.by", { author: entry.author }), entry.version && t("discover.version", { version: entry.version })]
            .filter(Boolean)
            .join(" · ")}
        </span>
        {entry.byAnthropic && <AnthropicMark className="-ml-1" />}
        {entry.page && (
          <Button size="sm" variant="ghost" className="-my-1 h-7 text-info" onClick={() => api.openCatalogPage(entry.id).catch((e) => setError(errorText(e)))}>
            <ExternalLink aria-hidden className="size-3.5" />
            {t("discover.homepage")}
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-danger">
          {error}
        </p>
      )}

      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-4 rounded-lg bg-surface-2 px-3 py-2.5">
        <div aria-live="polite" className="min-w-0">
          <h3 className={factLabel}>
            <ShieldCheck aria-hidden className="size-3.5" />
            {t("discover.runsLabel")}
          </h3>
          {c ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {runs.length ? runs.map((r) => <RiskChip key={r.kind} risk={r} tone="info" />) : <span className="text-[13px]">{t("discover.runsNone")}</span>}
              {scripts && <RiskChip risk={scripts} tone="muted" text={t("discover.hasScripts")} />}
            </div>
          ) : lookup.busy ? (
            <p className="flex items-center gap-1.5 text-[13px] text-muted">
              <LoaderCircle aria-hidden className="size-3.5 animate-spin" />
              {t("discover.lookingUp")}
            </p>
          ) : lookup.error ? (
            <p className="text-[13px]">
              {t("discover.lookupFailed", { error: lookup.error })}{" "}
              <button type="button" onClick={lookUp} className="rounded font-medium text-accent hover:underline">
                {t("review.tryAgain")}
              </button>
            </p>
          ) : (
            <p className="text-[13px]">{entry.source === "command" ? t("discover.fromCommand") : t("discover.unknown", { from: entry.from ?? entry.source })}</p>
          )}
        </div>
        {c?.cost && (
          <div className="text-right">
            <h3 className={cx(factLabel, "justify-end")}>
              <Gauge aria-hidden className="size-3.5" />
              {t("detail.cost")}
            </h3>
            <p className="text-[13px]">{tx("detail.costSession", { total: <span className="font-mono font-medium">≈{c.cost.total.toLocaleString(locale())}</span> })}</p>
          </div>
        )}
      </div>

      {!pending && needsConsent && (
        <label className="mt-3 flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={accepted} className="size-4 accent-[var(--accent)]" onChange={(e) => setAccepted(e.target.checked)} />
          {t(c ? "review.acceptFlags" : "review.acceptUnknown")}
        </label>
      )}

      {entry.description && (
        <>
          <p ref={desc} className={cx("mt-3 text-[13px] leading-relaxed", !more && "line-clamp-3")}>
            {entry.description}
          </p>
          {long && (
            <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="mt-0.5 rounded text-xs font-medium text-accent hover:underline">
              {more ? t("discover.less") : t("discover.more")}
            </button>
          )}
        </>
      )}

      {c && c.children.length > 0 && (
        <div className="mt-4">
          <ChildGroups items={c.children} />
        </div>
      )}
    </Modal>
  );
}

function UninstallDialog({ items }: { items: Item[] }) {
  const t = useT();
  const confirm = useStore((s) => s.confirm);
  const run = useStore((s) => s.run);
  const close = () => confirm(null);
  const many = items.length > 1;
  // Snapshot data from older builds has no dataBytes; treat undefined like null.
  const withData = items.filter((i) => i.dataBytes != null);
  const dataBytes = withData.reduce((n, i) => n + (i.dataBytes ?? 0), 0);
  const [deleteData, setDeleteData] = useState(false);
  return (
    <Modal
      title={many ? t("dialogs.uninstallMany", { count: items.length }) : t("dialogs.uninstallOne", { name: items[0].name })}
      onClose={close}
      footer={
        <>
          <Button data-autofocus onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              close();
              void run(items.map((i) => ({ itemId: i.id, action: "uninstall" as const, deleteData })));
            }}
          >
            <Trash2 aria-hidden className="size-4" />
            {many ? t("dialogs.uninstallN", { count: items.length }) : t("dialogs.uninstall")}
          </Button>
        </>
      }
    >
      <ul className="divide-y divide-border rounded-md border border-border">
        {items.map((i) => (
          <li key={i.id} className="flex gap-3 px-3 py-2.5">
            <KindIcon kind={i.kind} className="mt-0.5 size-4" />
            <div className="min-w-0">
              <div className="text-[13px] font-medium">
                {i.name} <span className="font-normal text-muted">· {sourceLabel[i.source]}</span>
              </div>
              <p className="text-xs text-muted">{uninstallEffect(i)}</p>
            </div>
          </li>
        ))}
      </ul>
      {withData.length > 0 && (
        <label className="mt-3 flex items-start gap-3">
          <input
            type="checkbox"
            checked={deleteData}
            onChange={(e) => setDeleteData(e.target.checked)}
            className="mt-0.5 size-4 accent-[var(--accent)]"
          />
          <span>
            <span className="block text-[13px] font-semibold">{t("dialogs.deleteData", { size: formatBytes(dataBytes) })}</span>
            <span className="block text-xs text-muted">
              {many ? t("dialogs.dataKept", { count: withData.length }) : t("dialogs.dataKeptOne")} {t("dialogs.dataStays")}
            </span>
          </span>
        </label>
      )}
      {items.some((i) => i.kind === "plugin") && <p className="mt-3 text-xs text-muted">{t("dialogs.restart")}</p>}
    </Modal>
  );
}

function CommandDialog({ job }: { job: Job }) {
  const t = useT();
  const confirm = useStore((s) => s.confirm);
  const run = useStore((s) => s.run);
  const close = () => confirm(null);
  return (
    <Modal
      wide
      title={t("dialogs.commandTitle", { name: job.itemName })}
      onClose={close}
      footer={
        <>
          <Button data-autofocus onClick={close}>
            {t("dialogs.dontRun")}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              close();
              void run([{ itemId: job.itemId, action: job.action, acceptCommand: job.confirm?.sha256 }]);
            }}
          >
            {t("dialogs.runCommand")}
          </Button>
        </>
      }
    >
      <div className="mb-3 flex gap-2 rounded-md border border-warn/35 bg-warn/10 px-3 py-2 text-[13px]">
        <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warn" />
        <span>{t("dialogs.commandWarning")}</span>
      </div>
      <pre className="max-h-72 overflow-auto rounded-md border border-border bg-bg p-3 font-mono text-xs whitespace-pre-wrap">
        {job.confirm?.command}
      </pre>
      <p className="mt-2 font-mono text-[11px] break-all text-muted">sha256 {job.confirm?.sha256}</p>
    </Modal>
  );
}

/** `claude mcp remove` for a server you added; it says what that changes for its scope. */
function McpRemoveDialog({ server: s }: { server: McpServer }) {
  const t = useT();
  const confirm = useStore((st) => st.confirm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => confirm(null);
  const folder = s.folder ? folderName(s.folder) : "";
  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.mcpRemove(s.name, s.scope!, s.folder);
      const { mcp, setMcp } = useStore.getState();
      if (mcp) setMcp({ ...mcp, servers: mcp.servers.filter((x) => !sameServer(x, s)) });
      useStore.setState((st) => {
        const mcpIndividual = { ...st.mcpIndividual };
        delete mcpIndividual[rowKey(s)];
        return { mcpIndividual, mcpConfigured: st.mcpConfigured?.filter((x) => !sameServer(x, s)) ?? null };
      });
      close();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  return (
    <Modal
      title={t("mcp.removeTitle", { name: s.name })}
      onClose={close}
      footer={
        <>
          <Button data-autofocus onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button variant="danger" disabled={busy} onClick={() => void remove()}>
            {busy ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : <Trash2 aria-hidden className="size-4" />}
            {busy ? t("mcp.removing") : t("mcp.removeButton")}
          </Button>
        </>
      }
    >
      <p className="text-[13px]">
        {s.scope === "project" ? t("mcp.removeProject", { folder }) : s.scope === "local" ? t("mcp.removeLocal", { folder }) : t("mcp.removeUser")}
      </p>
      <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted">
        {t("mcp.removeRuns")}
        <code className="rounded-md border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-fg">
          claude mcp remove {/\s/.test(s.name) ? `"${s.name}"` : s.name} -s {s.scope}
        </code>
      </p>
      {s.transport && <p className="mt-2 text-[13px]">{t("mcp.removeOAuth")}</p>}
      <p className="mt-2 text-xs text-muted">{t("mcp.removeRestart")}</p>
      {error && (
        <p role="alert" className="mt-2 text-xs text-danger">
          {t("mcp.removeFailed", { error })}
        </p>
      )}
    </Modal>
  );
}

/** A plugin's server can't be turned off alone, so this turns off its plugin. */
function PluginOffDialog({ item, server }: { item: Item; server: McpServer }) {
  const t = useT();
  const confirm = useStore((s) => s.confirm);
  const run = useStore((s) => s.run);
  const close = () => confirm(null);
  return (
    <Modal
      title={t("mcp.pluginOffTitle", { name: item.name })}
      onClose={close}
      footer={
        <>
          <Button data-autofocus onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              close();
              void run([{ itemId: item.id, action: "disable" }]);
            }}
          >
            <PowerOff aria-hidden className="size-4" />
            {t("menu.turnOff")}
          </Button>
        </>
      }
    >
      <p className="text-[13px]">{t("mcp.pluginOffBody", { server: server.name })}</p>
      <p className="mt-2 text-xs text-muted">{t("app.restartNeeded")}</p>
    </Modal>
  );
}

export function ConfirmDialogs() {
  const confirmation = useStore((s) => s.confirmation);
  if (!confirmation) return null;
  switch (confirmation.type) {
    case "preview":
      return <PreviewDialog plan={confirmation.plan} />;
    case "update":
      return <ReviewSheet key={confirmation.items.map((i) => i.id).join("\n")} items={confirmation.items} />;
    case "uninstall":
      return <UninstallDialog items={confirmation.items} />;
    case "install":
      return <InstallDialog entry={confirmation.entry} />;
    case "command":
      return <CommandDialog job={confirmation.job} />;
    case "mcpRemove":
      return <McpRemoveDialog server={confirmation.server} />;
    case "pluginOff":
      return <PluginOffDialog item={confirmation.item} server={confirmation.server} />;
  }
}
