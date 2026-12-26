"use client";

import gsap from "gsap";
import { useLayoutEffect, type RefObject } from "react";

export const MOTION_OK = "(prefers-reduced-motion: no-preference)";

/** More entries than this at once is history being loaded, not a new reply: show it without motion. */
const MAX_ANIMATED_ENTRIES = 2;

function animateReply(entry: Element) {
  gsap.from(entry, { opacity: 0, x: -14, y: 10, duration: 0.32, ease: "power3.out", clearProps: "transform,opacity" });

  const cards = entry.querySelectorAll("[data-assistant-cards] > *");
  if (cards.length > 0) {
    gsap.from(cards, { opacity: 0, y: 14, scale: 0.96, duration: 0.36, delay: 0.08, stagger: 0.07, ease: "back.out(1.5)", clearProps: "transform,opacity" });
  }
  const rows = entry.querySelectorAll("[data-assistant-cards] li");
  if (rows.length > 0) {
    gsap.from(rows, { opacity: 0, x: -10, duration: 0.26, delay: 0.16, stagger: 0.045, ease: "power2.out", clearProps: "transform,opacity" });
  }
  const bars = entry.querySelectorAll("[data-assistant-bar]");
  if (bars.length > 0) {
    gsap.from(bars, { scaleX: 0, transformOrigin: "left center", duration: 0.6, delay: 0.25, stagger: 0.08, ease: "power2.out", clearProps: "transform" });
  }
}

/**
 * Animates what appears inside the conversation: messages, cards, options, typing and recording.
 * Everything is visible without it, so reduced motion simply skips the hook's work.
 */
export function useAssistantMotion(rootRef: RefObject<HTMLElement | null>, variant: "page" | "panel" | "mini", ready: boolean) {
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !ready) return;

    const mm = gsap.matchMedia();
    mm.add(MOTION_OK, (context) => {
      const seen = new WeakSet<Element>();
      const fresh = (selector: string) =>
        [...root.querySelectorAll(selector)].filter((el) => {
          if (seen.has(el)) return false;
          seen.add(el);
          return true;
        });

      const animateNew = () => {
        context.add(() => {
          const entries = fresh("[data-assistant-entry]");
          if (entries.length <= MAX_ANIMATED_ENTRIES) {
            for (const entry of entries) {
              if (entry.getAttribute("data-assistant-entry") === "assistant") animateReply(entry);
              // Saved user messages replace the one already animated while sending.
              else if (entry.hasAttribute("data-assistant-sending")) {
                gsap.from(entry, { opacity: 0, x: 28, y: 12, scale: 0.94, transformOrigin: "right bottom", duration: 0.3, ease: "back.out(1.4)", clearProps: "transform,opacity" });
                gsap.fromTo(root.querySelectorAll("[data-assistant-send-icon]"), { x: 0, opacity: 1 }, { x: 16, opacity: 0, duration: 0.16, repeat: 1, yoyo: true, ease: "power2.in", clearProps: "transform,opacity" });
              }
            }
          }

          for (const options of fresh("[data-assistant-options]")) {
            gsap.from(options, { opacity: 0, y: 8, duration: 0.24, ease: "power2.out", clearProps: "transform,opacity" });
            gsap.from(options.querySelectorAll("button"), { opacity: 0, scale: 0.9, duration: 0.24, stagger: 0.035, ease: "back.out(1.6)", clearProps: "transform,opacity" });
          }
          for (const wrap of fresh("[data-assistant-typing]")) {
            gsap.from(wrap, { opacity: 0, y: 8, duration: 0.2, ease: "power2.out", clearProps: "transform,opacity" });
            gsap.fromTo(wrap.querySelectorAll("[data-assistant-dot]"), { y: 2, opacity: 0.35 }, { y: -3, opacity: 1, duration: 0.34, stagger: 0.11, repeat: -1, yoyo: true, ease: "sine.inOut" });
          }
          for (const recording of fresh("[data-assistant-recording]")) {
            gsap.from(recording, { opacity: 0, scale: 0.9, duration: 0.22, ease: "back.out(1.6)", clearProps: "transform,opacity" });
            gsap.fromTo(recording.querySelectorAll("[data-assistant-rec-dot]"), { scale: 0.8, opacity: 0.4 }, { scale: 1.3, opacity: 1, duration: 0.5, repeat: -1, yoyo: true, ease: "sine.inOut" });
          }
        });
      };

      // What is already on screen when opening or expanding stays still; only the greeting gets an entrance.
      root.querySelectorAll("[data-assistant-entry],[data-assistant-options]").forEach((el) => seen.add(el));
      const intro = root.querySelectorAll("[data-assistant-intro]");
      if (intro.length > 0) gsap.from(intro, {
        y: 12,
        // The page is already painted by the server: moving it is fine, blanking it would flicker.
        ...(variant === "page" ? {} : { opacity: 0 }),
        duration: 0.32,
        delay: variant === "page" ? 0 : 0.08,
        stagger: 0.05,
        ease: "power2.out",
        clearProps: "transform,opacity",
      });
      animateNew();

      const observer = new MutationObserver(animateNew);
      observer.observe(root, { childList: true, subtree: true });
      return () => observer.disconnect();
    });

    return () => mm.revert();
  }, [rootRef, variant, ready]);
}

/** Plays the closing motion on a lifeless copy, so closing never waits and focus returns right away. */
export function playExit(surface: HTMLElement, isPanel: boolean, isMobile: boolean) {
  const rect = surface.getBoundingClientRect();
  const scrollTops = [...surface.querySelectorAll("*")].map((el) => el.scrollTop);
  queueMicrotask(() => {
    if (surface.isConnected || rect.width === 0 || !window.matchMedia(MOTION_OK).matches) return;
    const ghost = surface.cloneNode(true) as HTMLElement;
    ghost.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
    ghost.setAttribute("aria-hidden", "true");
    ghost.setAttribute("data-assistant-ghost", "true");
    ghost.inert = true;
    Object.assign(ghost.style, {
      position: "fixed",
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      maxWidth: "none",
      margin: "0",
      zIndex: "39",
      pointerEvents: "none",
    });
    document.body.append(ghost);
    [...ghost.querySelectorAll("*")].forEach((el, i) => {
      if (scrollTops[i]) el.scrollTop = scrollTops[i];
    });
    gsap.to(ghost, {
      ...(isPanel ? (isMobile ? { y: rect.height } : { x: rect.width }) : { scale: 0.7, y: 24, opacity: 0, transformOrigin: "right bottom" }),
      duration: isPanel ? 0.26 : 0.18,
      ease: "power2.in",
      onComplete: () => ghost.remove(),
    });
  });
}
