import claude from "@lobehub/icons-static-svg/icons/claudecode.svg";
import desktop from "@lobehub/icons-static-svg/icons/claude.svg";
import codex from "@lobehub/icons-static-svg/icons/codex.svg";
import cursor from "@lobehub/icons-static-svg/icons/cursor.svg";
import type { CSSProperties } from "react";
import { UsersRound } from "lucide-react";
import type { Client } from "../lib/inventory";
import { cx } from "../lib/cx";

// Lobe Icons, MIT. Only the four imported marks are bundled. The surrounding control supplies the label.
const marks = { claude, desktop, codex, cursor };

export function optionMark(agent: Client) {
  return agent === "all" ? undefined : { "--agent-mark": `url("${marks[agent]}")` } as CSSProperties;
}

export function AgentIcon({ agent, className }: { agent: Client; className?: string }) {
  const style = cx("inline-block shrink-0 align-middle", className ?? "size-4");
  if (agent === "all") return <UsersRound aria-hidden className={style} />;
  return <span aria-hidden="true" data-agent={agent} className={style}
    style={{ mask: `url("${marks[agent]}") center / contain no-repeat`, backgroundColor: "currentColor", forcedColorAdjust: "none" }} />;
}
