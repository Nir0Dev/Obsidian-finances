export type LauncherMode = "closed" | "mini" | "panel";

export type LauncherHistoryState = {
  mode: LauncherMode;
  historyDepth: number;
  pendingHistoryPops: number;
};

export type LauncherHistoryEffect =
  | { type: "push"; step: "mini" | "panel" }
  | { type: "go"; delta: number }
  | null;

export type LauncherHistoryEvent =
  | { type: "open_mini" }
  | { type: "expand_panel" }
  | { type: "collapse_mini" }
  | { type: "close_ui" }
  | { type: "navigate_away" }
  | { type: "popstate" };

export const INITIAL_LAUNCHER_HISTORY_STATE: LauncherHistoryState = {
  mode: "closed",
  historyDepth: 0,
  pendingHistoryPops: 0,
};

/**
 * Pure state machine coordinating quick-box / panel modes with browser history entries.
 * - Keeps pendingHistoryPops accurate across close + reopen cycles so Back always works.
 * - navigate_away (e.g. clicking "Abrir página" or navigating to /dashboard/assistant)
 *   closes without calling history.go so it never races with Next.js navigation.
 */
export function reduceLauncherHistory(
  state: LauncherHistoryState,
  event: LauncherHistoryEvent,
): { state: LauncherHistoryState; effect: LauncherHistoryEffect } {
  switch (event.type) {
    case "open_mini": {
      if (state.mode !== "closed") return { state, effect: null };
      return {
        state: {
          mode: "mini",
          historyDepth: 1,
          pendingHistoryPops: state.pendingHistoryPops,
        },
        effect: { type: "push", step: "mini" },
      };
    }

    case "expand_panel": {
      if (state.mode === "panel") return { state, effect: null };
      const nextDepth = state.historyDepth + 1;
      return {
        state: {
          mode: "panel",
          historyDepth: nextDepth,
          pendingHistoryPops: state.pendingHistoryPops,
        },
        effect: { type: "push", step: "panel" },
      };
    }

    case "collapse_mini": {
      if (state.mode !== "panel") return { state, effect: null };
      if (state.historyDepth >= 2) {
        return {
          state: {
            mode: "mini",
            historyDepth: state.historyDepth - 1,
            pendingHistoryPops: state.pendingHistoryPops + 1,
          },
          effect: { type: "go", delta: -1 },
        };
      }
      return {
        state: {
          mode: "mini",
          historyDepth: state.historyDepth,
          pendingHistoryPops: state.pendingHistoryPops,
        },
        effect: null,
      };
    }

    case "close_ui": {
      if (state.mode === "closed") return { state, effect: null };
      if (state.historyDepth > 0) {
        return {
          state: {
            mode: "closed",
            historyDepth: 0,
            pendingHistoryPops: state.pendingHistoryPops + 1,
          },
          effect: { type: "go", delta: -state.historyDepth },
        };
      }
      return {
        state: {
          mode: "closed",
          historyDepth: 0,
          pendingHistoryPops: state.pendingHistoryPops,
        },
        effect: null,
      };
    }

    case "navigate_away": {
      return {
        state: {
          mode: "closed",
          historyDepth: 0,
          pendingHistoryPops: 0,
        },
        effect: null,
      };
    }

    case "popstate": {
      if (state.pendingHistoryPops > 0) {
        return {
          state: {
            ...state,
            pendingHistoryPops: state.pendingHistoryPops - 1,
          },
          effect: null,
        };
      }
      if (state.mode === "panel") {
        return {
          state: {
            mode: "mini",
            historyDepth: Math.max(0, state.historyDepth - 1),
            pendingHistoryPops: 0,
          },
          effect: null,
        };
      }
      if (state.mode === "mini") {
        return {
          state: {
            mode: "closed",
            historyDepth: 0,
            pendingHistoryPops: 0,
          },
          effect: null,
        };
      }
      return { state, effect: null };
    }
  }
}
