import claude from "@lobehub/icons-static-svg/icons/claudecode-color.svg";
import desktop from "@lobehub/icons-static-svg/icons/claude-color.svg";
import codex from "@lobehub/icons-static-svg/icons/codex-color.svg";
import cursor from "./cursor-cube.svg";
import type { CSSProperties } from "react";
import { UsersRound } from "lucide-react";
import type { Client } from "../lib/inventory";
import { cx } from "../lib/cx";

// Claude and Codex from Lobe Icons (MIT). Cursor's CUBE_25D.svg is from https://cursor.com/brand.
const marks = { claude, desktop, codex, cursor };

export function optionMark(agent: Client) {
  return agent === "all" ? undefined : { "--agent-mark": `url("${marks[agent]}")` } as CSSProperties;
}

export function AgentIcon({ agent, className }: { agent: Client; className?: string }) {
  const style = cx("inline-block shrink-0 align-middle", className ?? "size-4");
  if (agent === "all") return <UsersRound aria-hidden className={style} />;
  return <img src={marks[agent]} data-agent={agent} alt="" aria-hidden="true" draggable={false}
    className={cx(style, "agent-mark object-contain")} />;
}
