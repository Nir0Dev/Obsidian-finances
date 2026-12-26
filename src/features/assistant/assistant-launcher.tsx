"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadAssistantSessionAction, type AssistantSessionLoadResult } from "./actions";
import { AssistantLogo } from "./assistant-logo";
import {
  INITIAL_LAUNCHER_HISTORY_STATE,
  reduceLauncherHistory,
  type LauncherHistoryEvent,
  type LauncherHistoryState,
} from "./quick-box-history";

const AssistantOverlay = dynamic(
  () => import("./assistant-overlay").then((mod) => mod.AssistantOverlay),
  { ssr: false },
);

export const ASSISTANT_CONSENT_REVOKED_EVENT = "obsidian:assistant-consent-revoked";

type LoadedSession = Extract<AssistantSessionLoadResult, { ok: true }>;

export function AssistantLauncher() {
  const pathname = usePathname();
  const [historyState, setHistoryState] = useState<LauncherHistoryState>(INITIAL_LAUNCHER_HISTORY_STATE);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [session, setSession] = useState<LoadedSession | null>(null);
  const [sessionStartIndex, setSessionStartIndex] = useState(0);

  const historyRef = useRef<LauncherHistoryState>(INITIAL_LAUNCHER_HISTORY_STATE);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const loadSeqRef = useRef(0);

  const isAssistantPage =
    pathname === "/dashboard/assistant" || pathname.startsWith("/dashboard/assistant/");
  const activeMode = isAssistantPage ? "closed" : historyState.mode;

  const dispatchHistory = useCallback((event: LauncherHistoryEvent) => {
    const prev = historyRef.current;
    const { state: next, effect } = reduceLauncherHistory(prev, event);
    historyRef.current = next;
    setHistoryState(next);

    if (typeof window !== "undefined" && effect) {
      if (effect.type === "push") {
        window.history.pushState({ assistantStep: effect.step }, "");
      } else if (effect.type === "go") {
        const currentStep = window.history.state?.assistantStep;
        if (currentStep === "panel" || currentStep === "mini") {
          window.history.go(effect.delta);
        } else {
          // History was already moved away (e.g., navigation); don't leave a dangling pending pop.
          historyRef.current = { ...next, pendingHistoryPops: Math.max(0, next.pendingHistoryPops - 1) };
          setHistoryState(historyRef.current);
        }
      }
    }

    if (prev.mode !== "closed" && next.mode === "closed") {
      loadSeqRef.current += 1;
      setSession(null);
      setLoadError(null);
      setLoading(false);
      if (event.type !== "navigate_away") {
        requestAnimationFrame(() => {
          triggerRef.current?.focus();
        });
      }
    }
  }, []);

  const fetchSession = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await loadAssistantSessionAction();
      if (seq !== loadSeqRef.current) return;
      if (!res.ok) {
        setLoadError(res.error);
        return;
      }
      setSession(res);
      setSessionStartIndex(res.messages.length);
    } catch {
      if (seq !== loadSeqRef.current) return;
      setLoadError("No pudimos cargar el asistente. Intentá nuevamente.");
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  const openQuickBox = useCallback(() => {
    if (historyRef.current.mode !== "closed") return;
    dispatchHistory({ type: "open_mini" });
    void fetchSession();
  }, [dispatchHistory, fetchSession]);

  const expandToPanel = useCallback(() => {
    dispatchHistory({ type: "expand_panel" });
  }, [dispatchHistory]);

  const collapseToMini = useCallback(() => {
    dispatchHistory({ type: "collapse_mini" });
  }, [dispatchHistory]);

  const closeAll = useCallback(() => {
    dispatchHistory({ type: "close_ui" });
  }, [dispatchHistory]);

  const handleNavigateToPage = useCallback(() => {
    dispatchHistory({ type: "navigate_away" });
  }, [dispatchHistory]);

  // Persistent popstate listener across the entire launcher lifetime so close + reopen + Back always works.
  useEffect(() => {
    function onPopState() {
      dispatchHistory({ type: "popstate" });
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [dispatchHistory]);

  // Escape steps back one level: panel -> mini -> closed.
  useEffect(() => {
    if (activeMode === "closed") return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (historyRef.current.mode === "panel") {
        dispatchHistory({ type: "collapse_mini" });
      } else {
        dispatchHistory({ type: "close_ui" });
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeMode, dispatchHistory]);

  // When navigating to /dashboard/assistant (e.g., from sidebar), reset mode so returning never reopens the box.
  useEffect(() => {
    if (isAssistantPage && historyRef.current.mode !== "closed") {
      const id = requestAnimationFrame(() => {
        dispatchHistory({ type: "navigate_away" });
      });
      return () => cancelAnimationFrame(id);
    }
  }, [isAssistantPage, dispatchHistory]);

  // Immediately clear open quick-box / panel if consent is revoked from Settings.
  useEffect(() => {
    function onConsentRevoked() {
      loadSeqRef.current += 1;
      setSession((prev) =>
        prev
          ? {
              ...prev,
              consented: false,
              messages: [],
              chatOptions: { accounts: [], categories: [], movementStates: {} },
            }
          : null,
      );
      setSessionStartIndex(0);
    }
    window.addEventListener(ASSISTANT_CONSENT_REVOKED_EVENT, onConsentRevoked);
    return () => window.removeEventListener(ASSISTANT_CONSENT_REVOKED_EVENT, onConsentRevoked);
  }, []);

  if (isAssistantPage) {
    return null;
  }

  return (
    <>
      {activeMode === "closed" && (
        <button
          ref={triggerRef}
          type="button"
          onClick={openQuickBox}
          aria-label="Abrir asistente financiero"
          aria-expanded={false}
          aria-controls="assistant-quick-box"
          className="assistant-launcher-btn button-primary fixed bottom-[calc(var(--dashboard-nav-height,86px)+8px)] right-3.5 z-40 !h-12 !min-h-12 !w-12 !min-w-12 gap-2 !p-0 shadow-xl sm:!w-auto sm:!px-4 lg:bottom-6 lg:right-6"
        >
          <AssistantLogo size={20} className="shrink-0" />
          <span className="hidden sm:inline">Asistente</span>
        </button>
      )}

      {activeMode !== "closed" && (
        <AssistantOverlay
          mode={activeMode}
          loading={loading}
          loadError={loadError}
          session={session}
          sessionStartIndex={sessionStartIndex}
          onRetryLoad={() => void fetchSession()}
          onExpand={expandToPanel}
          onCollapseToMini={collapseToMini}
          onClose={closeAll}
          onNavigateToPage={handleNavigateToPage}
          onConsentAccepted={() => void fetchSession()}
        />
      )}
    </>
  );
}
