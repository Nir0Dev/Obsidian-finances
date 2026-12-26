"use client";

import gsap from "gsap";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef } from "react";
import type { AssistantSessionLoadResult } from "./actions";
import { AssistantChat } from "./assistant-chat";
import { AssistantLogo } from "./assistant-logo";
import { MOTION_OK, playExit } from "./assistant-motion";

export type OverlayMode = "mini" | "panel";

type LoadedSession = Extract<AssistantSessionLoadResult, { ok: true }>;

type AssistantOverlayProps = {
  mode: OverlayMode;
  loading: boolean;
  loadError: string | null;
  session: LoadedSession | null;
  sessionStartIndex: number;
  onRetryLoad: () => void;
  onExpand: () => void;
  onCollapseToMini: () => void;
  onClose: () => void;
  onNavigateToPage: () => void;
  onConsentAccepted: () => void;
};

export function AssistantOverlay({
  mode,
  loading,
  loadError,
  session,
  sessionStartIndex,
  onRetryLoad,
  onExpand,
  onCollapseToMini,
  onClose,
  onNavigateToPage,
  onConsentAccepted,
}: AssistantOverlayProps) {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);

  const isPanel = mode === "panel";

  // Quick box grows from the button; the panel slides from the side on desktop and from below on phones.
  useLayoutEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    const mm = gsap.matchMedia();
    mm.add({ motion: MOTION_OK, desktop: "(min-width: 1024px)" }, (context) => {
      const { motion, desktop } = context.conditions as { motion: boolean; desktop: boolean };
      if (!motion) return;
      if (mode === "mini") {
        gsap.from(surface, { opacity: 0, y: 28, scale: 0.82, transformOrigin: "right bottom", duration: 0.36, ease: "back.out(1.5)", clearProps: "transform,opacity" });
      } else {
        gsap.from(surface, { ...(desktop ? { xPercent: 100 } : { yPercent: 100 }), duration: 0.38, ease: "power3.out", clearProps: "transform" });
        if (backdropRef.current) gsap.from(backdropRef.current, { opacity: 0, duration: 0.3, clearProps: "opacity" });
      }
      gsap.from(surface.querySelectorAll("[data-assistant-header-logo]"), { rotate: -120, scale: 0.6, duration: 0.55, delay: 0.06, ease: "back.out(1.6)", clearProps: "transform" });
    });
    return () => mm.revert();
  }, [mode]);

  // The quick box adjusts its height smoothly when a reply arrives, keeping the composer in place.
  useLayoutEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || isPanel) return;
    const mm = gsap.matchMedia();
    mm.add(MOTION_OK, (context) => {
      let height = surface.offsetHeight;
      const observer = new MutationObserver(() => {
        const from = gsap.isTweening(surface) ? surface.offsetHeight : height;
        surface.style.height = "";
        const to = surface.offsetHeight;
        height = to;
        if (Math.abs(to - from) < 3) return;
        context.add(() => {
          gsap.fromTo(surface, { height: from }, { height: to, duration: 0.28, ease: "power2.out", overwrite: "auto", clearProps: "height" });
        });
      });
      observer.observe(surface, { childList: true, subtree: true });
      return () => observer.disconnect();
    });
    return () => mm.revert();
  }, [isPanel]);

  // Closing motion, whatever closed it (button, Escape, Back or navigation).
  const isPanelRef = useRef(isPanel);
  useLayoutEffect(() => {
    isPanelRef.current = isPanel;
  }, [isPanel]);
  useLayoutEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    return () => playExit(surface, isPanelRef.current, window.innerWidth < 1024);
  }, []);

  // The expanded panel is modal: Tab cycles inside it instead of reaching the page behind.
  useEffect(() => {
    if (!isPanel) return;
    function onKeyDown(event: KeyboardEvent) {
      const surface = surfaceRef.current;
      if (event.key !== "Tab" || !surface) return;
      const focusable = [
        ...surface.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ].filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0);
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) return;
      const active = document.activeElement;
      const outside = !surface.contains(active);
      if (event.shiftKey ? active === first || outside : active === last || outside) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isPanel]);

  // Keep focus logical without losing active input focus (cancel RAF on unmount/change)
  useEffect(() => {
    const rafId = requestAnimationFrame(() => {
      const input = surfaceRef.current?.querySelector<HTMLTextAreaElement>("#assistant-input");
      if (input && !input.disabled) {
        if (document.activeElement !== input) input.focus({ preventScroll: true });
      } else {
        closeBtnRef.current?.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [mode, session?.consented]);

  return (
    <div
      data-assistant-root="true"
      id={isPanel ? "assistant-floating-panel" : "assistant-quick-box"}
      role={isPanel ? "dialog" : "region"}
      aria-modal={isPanel ? true : undefined}
      aria-labelledby="assistant-overlay-title"
      className={
        isPanel
          ? "fixed inset-0 z-50 flex justify-end"
          : "fixed inset-x-3 bottom-[calc(var(--dashboard-nav-height,86px)+8px)] z-40 sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-[360px]"
      }
    >
      {isPanel && (
        <div
          ref={backdropRef}
          aria-hidden="true"
          onClick={onClose}
          className="hidden flex-1 bg-black/45 backdrop-blur-[2px] lg:block"
        />
      )}

      <div
        ref={surfaceRef}
        className={
          isPanel
            ? "flex h-dvh w-full flex-col bg-[var(--panel)] shadow-2xl lg:max-w-[440px] lg:border-l lg:border-[var(--line)]"
            : "flex flex-col overflow-hidden rounded-[20px] border border-[var(--line)] bg-[var(--panel)] shadow-[0_16px_48px_rgb(0_0_0/.42)]"
        }
      >
        <header
          className={`flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--sidebar)] ${
            isPanel ? "px-4 py-3" : "px-3.5 py-2"
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            <span
              data-assistant-header-logo="true"
              className={`inline-flex shrink-0 items-center justify-center bg-[var(--accent-soft)] text-[var(--action)] ${
                isPanel ? "h-8 w-8 rounded-xl" : "h-7 w-7 rounded-lg"
              }`}
            >
              <AssistantLogo size={isPanel ? 20 : 18} />
            </span>
            <h2
              id="assistant-overlay-title"
              className={`truncate font-semibold text-[var(--ink)] ${isPanel ? "text-base" : "text-[13px]"}`}
            >
              Asistente
            </h2>
          </div>

          <div className="flex items-center gap-1">
            {isPanel ? (
              <>
                <button
                  type="button"
                  onClick={onCollapseToMini}
                  className="inline-flex min-h-11 items-center rounded-xl px-2.5 text-xs font-medium text-[var(--muted)] transition-colors hover:bg-[var(--raised)] hover:text-[var(--ink)]"
                >
                  Recuadro
                </button>
                <Link
                  href="/dashboard/assistant"
                  onClick={onNavigateToPage}
                  className="inline-flex min-h-11 items-center rounded-xl px-2.5 text-xs font-medium text-[var(--muted)] transition-colors hover:bg-[var(--raised)] hover:text-[var(--ink)]"
                >
                  Abrir página
                </Link>
              </>
            ) : (
              <button
                type="button"
                onClick={onExpand}
                className="inline-flex min-h-11 items-center rounded-xl px-2.5 text-xs font-medium text-[var(--action)] transition-colors hover:bg-[var(--accent-soft)]"
              >
                Desplegar chat
              </button>
            )}

            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label="Cerrar asistente"
              className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-full transition-colors ${
                isPanel
                  ? "bg-[var(--raised)] text-[var(--ink)] hover:bg-[var(--accent-soft)] hover:text-[var(--action)]"
                  : "text-[var(--muted)] hover:bg-[var(--raised)] hover:text-[var(--ink)]"
              }`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={isPanel ? "h-5 w-5" : "h-4 w-4"}
              >
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
          </div>
        </header>

        <div className={isPanel ? "flex min-h-0 flex-1 flex-col" : "flex min-h-0 flex-col"}>
          {loading && !session ? (
            <div className="flex flex-1 items-center justify-center p-5 text-xs text-[var(--muted)]">
              Cargando asistente…
            </div>
          ) : loadError && !session ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-5 text-center">
              <p role="alert" className="text-xs text-[var(--negative)]">
                {loadError}
              </p>
              <button type="button" onClick={onRetryLoad} className="button-secondary min-h-11 text-xs">
                Reintentar
              </button>
            </div>
          ) : session ? (
            <AssistantChat
              consented={session.consented}
              initialMessages={session.messages}
              initialUsage={session.usage}
              initialChatOptions={session.chatOptions}
              variant={mode}
              sessionStartIndex={sessionStartIndex}
              onRequestExpand={onExpand}
              onConsentAccepted={onConsentAccepted}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
