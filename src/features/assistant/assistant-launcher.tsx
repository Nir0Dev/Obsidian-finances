"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { loadAssistantSessionAction, type AssistantSessionLoadResult } from "./actions";
import { AssistantLogo } from "./assistant-logo";
import {
  INITIAL_LAUNCHER_HISTORY_STATE,
  reduceLauncherHistory,
  type LauncherHistoryEvent,
  type LauncherHistoryState,
} from "./quick-box-history";

const importOverlay = () => import("./assistant-overlay");

function preloadOverlay() {
  void importOverlay().catch(() => {});
}

export const ASSISTANT_CONSENT_REVOKED_EVENT = "obsidian:assistant-consent-revoked";

type LoadedSession = Extract<AssistantSessionLoadResult, { ok: true }>;

export function AssistantLauncher() {
  const pathname = usePathname();
  const [historyState, setHistoryState] = useState<LauncherHistoryState>(INITIAL_LAUNCHER_HISTORY_STATE);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [Overlay, setOverlay] = useState<Awaited<ReturnType<typeof importOverlay>>["AssistantOverlay"] | null>(null);
  const [session, setSession] = useState<LoadedSession | null>(null);
  const [sessionStartIndex, setSessionStartIndex] = useState(0);

  const historyRef = useRef<LauncherHistoryState>(INITIAL_LAUNCHER_HISTORY_STATE);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const loadSeqRef = useRef(0);
  const loadingRef = useRef(false);

  const activeMode = historyState.mode;

  const cancelLoad = useCallback(() => {
    loadSeqRef.current += 1;
    loadingRef.current = false;
    setLoading(false);
  }, []);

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
      cancelLoad();
      setSession(null);
      setLoadError(null);
      if (event.type !== "navigate_away") {
        requestAnimationFrame(() => {
          triggerRef.current?.focus();
        });
      }
    }
  }, [cancelLoad]);

  const fetchSession = useCallback(async (opening = false) => {
    if (loadingRef.current) return;
    const seq = ++loadSeqRef.current;
    loadingRef.current = true;
    setLoading(true);
    setImportError(null);
    try {
      const [res, overlayModule] = await Promise.all([
        loadAssistantSessionAction().catch((): AssistantSessionLoadResult => ({
          ok: false,
          error: "No pudimos cargar el asistente. Intentá nuevamente.",
        })),
        opening ? importOverlay() : null,
      ]);
      if (seq !== loadSeqRef.current) return;
      if (res.ok) {
        setSession(res);
        setSessionStartIndex(res.messages.length);
        setLoadError(null);
      } else {
        setLoadError(res.error);
      }
      if (overlayModule) {
        // Commit the loaded component and session together with the mode change.
        setOverlay(() => overlayModule.AssistantOverlay);
        dispatchHistory({ type: "open_mini" });
      }
    } catch {
      if (seq !== loadSeqRef.current) return;
      setImportError("No pudimos abrir el asistente. Tocá el botón para reintentar.");
    } finally {
      if (seq === loadSeqRef.current) {
        loadingRef.current = false;
        setLoading(false);
      }
    }
  }, [dispatchHistory]);

  const openQuickBox = useCallback(() => {
    if (historyRef.current.mode !== "closed") return;
    void fetchSession(true);
  }, [fetchSession]);

  const expandToPanel = useCallback(() => {
    dispatchHistory({ type: "expand_panel" });
  }, [dispatchHistory]);

  const collapseToMini = useCallback(() => {
    dispatchHistory({ type: "collapse_mini" });
  }, [dispatchHistory]);

  const closeAll = useCallback(() => {
    dispatchHistory({ type: "close_ui" });
  }, [dispatchHistory]);

  const handleNavigateToOptions = useCallback(() => {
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
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (historyRef.current.mode === "closed") {
        if (loadingRef.current) {
          event.preventDefault();
          cancelLoad();
        }
        return;
      }
      event.preventDefault();
      if (historyRef.current.mode === "panel") {
        dispatchHistory({ type: "collapse_mini" });
      } else {
        dispatchHistory({ type: "close_ui" });
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cancelLoad, dispatchHistory]);

  useLayoutEffect(() => {
    if (historyRef.current.mode === "closed" && loadingRef.current) cancelLoad();
  }, [pathname, cancelLoad]);

  // Immediately clear open quick-box / panel if consent is revoked from Settings.
  useEffect(() => {
    function onConsentRevoked() {
      cancelLoad();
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
  }, [cancelLoad]);

  return (
    <>
      {activeMode === "closed" && (
        <button
          ref={triggerRef}
          type="button"
          onClick={openQuickBox}
          onPointerEnter={preloadOverlay}
          onFocus={preloadOverlay}
          aria-label={loading ? "Abriendo asistente" : "Abrir asistente financiero"}
          aria-busy={loading || undefined}
          data-loading={loading || undefined}
          aria-expanded={false}
          aria-controls="assistant-quick-box"
          className="assistant-launcher-btn button-primary fixed bottom-[calc(var(--dashboard-nav-height,86px)+8px)] right-3.5 z-40 !h-12 !min-h-12 !w-12 !min-w-12 gap-2 !p-0 shadow-xl sm:!w-auto sm:!px-4 lg:bottom-6 lg:right-6"
        >
          <AssistantLogo size={20} className="shrink-0" />
          <span className="hidden sm:inline">Asistente</span>
        </button>
      )}

      {activeMode === "closed" && importError && (
        <p
          role="alert"
          className="fixed bottom-[calc(var(--dashboard-nav-height,86px)+64px)] right-3.5 z-40 max-w-64 rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-xs text-[var(--negative)] shadow-lg lg:bottom-20 lg:right-6"
        >
          {importError}
        </p>
      )}

      {activeMode !== "closed" && Overlay && (
        <Overlay
          mode={activeMode}
          loading={loading}
          loadError={loadError}
          session={session}
          sessionStartIndex={sessionStartIndex}
          onRetryLoad={() => void fetchSession()}
          onExpand={expandToPanel}
          onCollapseToMini={collapseToMini}
          onClose={closeAll}
          onNavigateToOptions={handleNavigateToOptions}
          onConsentAccepted={() => void fetchSession()}
        />
      )}
    </>
  );
}
