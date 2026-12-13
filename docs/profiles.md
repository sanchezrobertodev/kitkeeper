# Session preview and profiles

Choose **Claude Code → Clean Up → Session preview**. The preview is local and applies no switches until you approve the queue review.

1. Choose a scope. **All projects** and **Global** preview the global baseline. A selected project includes global and applicable parent entries, with only its own project or local marketplace switches editable. Desktop, managed, unknown-state and skill entries stay protected.
2. Enter a token budget. Toggle plugins to preview a different set. **Keep** holds a plugin at its current state in this preview and in profiles saved from it. Other Clean Up actions are independent.
3. Review unavailable capabilities and unknown costs. The estimate uses the same eligible entries for the current and proposed states. It approximates Claude Code's skill, agent and command listings. It excludes runtime tool definitions and hook output. Unknown costs are counted separately, so being below budget cannot guarantee a session fits.
4. Save under a unique name. Selecting a saved profile loads its proposal. Changing the active project never applies a saved profile. Profiles stay on this device and are scoped by project path.
5. Choose **Review profile**. Kitkeeper rescans before submitting a proposal and checks the targeted setting again in the queue. If the installation changed, reload current settings and review the differences. Only **Apply changes** starts jobs.

**Undo profile changes** reviews the inverse of the most recent profile batch in this scope during this launch. Only successful jobs with matching plugin identity and observed state qualify. A later successful action on that plugin invalidates its Undo. Clearing the job list or restarting Kitkeeper also clears eligibility. Undo runs the normal toggle commands. It does not restore whole configuration files or install old plugin versions.

Codex personal overrides retain their separate [one-step Undo](reviewed-operations.md). Cursor, Desktop and All agents have no estimated session profiles.
