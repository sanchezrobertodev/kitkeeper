import { create } from "zustand";
import { api, errorText } from "./api";
import type { AppUpdate, CloneStatus, DownloadProgress, LogLevel } from "./types";

/** Kitkeeper's own updates (the Tauri updater), separate from skill/plugin updates in store.ts. */
export type AppUpdatePhase = "idle" | "checking" | "upToDate" | "available" | "installing" | "error";

interface AppUpdateState {
  phase: AppUpdatePhase;
  update: AppUpdate | null;
  /** Set when running from the git clone; then updates pull and rebuild instead of using releases. */
  clone: CloneStatus | null;
  /** Output of the clone update. */
  log: string[];
  progress: DownloadProgress | null;
  error: string | null;
  /** The error came from installing, not checking. */
  installFailed: boolean;
  /** Banner hidden for this session. Settings still shows the update. */
  dismissed: boolean;
  notesOpen: boolean;

  /** `quiet` (the launch check) keeps network errors out of the banner. */
  check: (opts?: { quiet?: boolean }) => Promise<void>;
  install: () => Promise<void>;
  dismiss: () => void;
  setNotesOpen: (open: boolean) => void;
}

/** The release updater runs in the UI, so the UI writes its lines to the log. */
const note = (level: LogLevel, message: string) => void api.writeLog(level, "appUpdate", message).catch(() => {});

export const useAppUpdate = create<AppUpdateState>((set, get) => ({
  phase: "idle",
  update: null,
  clone: null,
  log: [],
  progress: null,
  error: null,
  installFailed: false,
  dismissed: false,
  notesOpen: false,

  check: async (opts) => {
    const { phase } = get();
    if (phase === "checking" || phase === "installing") return;
    set({ phase: "checking", error: null, installFailed: false });
    try {
      const clone = await api.cloneStatus();
      if (clone) {
        set({ clone, phase: clone.behind ? "available" : "upToDate", dismissed: opts?.quiet ? get().dismissed : false });
        return;
      }
      const update = await api.checkAppUpdate();
      set({ update, phase: update ? "available" : "upToDate", dismissed: opts?.quiet ? get().dismissed : false });
    } catch (e) {
      note("warn", `Couldn't check for a Kitkeeper update: ${errorText(e)}`);
      // A failed launch check (offline, no release feed yet) isn't worth a banner.
      set({ phase: opts?.quiet ? "idle" : "error", error: errorText(e) });
    }
  },

  install: async () => {
    const { clone } = get();
    if (clone) {
      if (get().phase === "installing" || clone.blocked || !clone.behind) return;
      set({ phase: "installing", log: [], error: null, installFailed: false, notesOpen: false, dismissed: false });
      try {
        await api.cloneUpdate((line) => set((s) => ({ log: [...s.log.slice(-199), line] })));
      } catch (e) {
        set({ phase: "error", error: errorText(e), installFailed: true });
      }
      return;
    }
    if (get().phase === "installing" || !get().update) return;
    set({ phase: "installing", progress: null, error: null, installFailed: false, notesOpen: false, dismissed: false });
    const version = get().update?.version;
    note("info", `Installing Kitkeeper ${version}`);
    try {
      await api.installAppUpdate((progress) => set({ progress }));
    } catch (e) {
      note("error", `Couldn't install Kitkeeper ${version}: ${errorText(e)}`);
      set({ phase: "error", error: errorText(e), installFailed: true });
    }
  },

  dismiss: () => set({ dismissed: true }),
  setNotesOpen: (notesOpen) => set({ notesOpen }),
}));
