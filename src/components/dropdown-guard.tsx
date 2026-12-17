"use client";

import { useEffect } from "react";

function getFloatingPanel(details: HTMLDetailsElement): { summary: HTMLElement; panel: HTMLElement } | null {
  const summary = details.querySelector(":scope > summary");
  const next = summary?.nextElementSibling;
  if (!(summary instanceof HTMLElement) || !(next instanceof HTMLElement) || !next.classList.contains("absolute")) {
    return null;
  }
  return { summary, panel: next };
}

function resetPanel(panel: HTMLElement) {
  panel.style.top = "";
  panel.style.bottom = "";
  panel.style.left = "";
  panel.style.right = "";
  panel.style.margin = "";
  panel.style.maxHeight = "";
  panel.style.maxWidth = "";
}

function positionPanel(details: HTMLDetailsElement) {
  const parts = getFloatingPanel(details);
  if (!parts) return;
  const { summary, panel } = parts;

  const viewportW = window.innerWidth;
  const viewportH = window.innerHeight;
  const margin = 12;

  panel.style.top = "calc(100% + 6px)";
  panel.style.bottom = "auto";
  panel.style.left = "auto";
  panel.style.right = "0px";
  panel.style.margin = "0px";
  panel.style.maxHeight = "";
  panel.style.maxWidth = `${Math.max(160, viewportW - margin * 2)}px`;

  let topBound = margin;
  let bottomBound = viewportH - margin;

  if (viewportW < 1024) {
    const mobileHeader = document.querySelector<HTMLElement>(".dashboard-mobile-header");
    if (mobileHeader && !mobileHeader.contains(details)) {
      topBound = Math.max(topBound, mobileHeader.getBoundingClientRect().bottom + 8);
    }
    const mobileNav = document.querySelector<HTMLElement>(".dashboard-navigation");
    if (mobileNav && !mobileNav.contains(details)) {
      bottomBound = Math.min(bottomBound, mobileNav.getBoundingClientRect().top - 8);
    }
  }

  const summaryRect = summary.getBoundingClientRect();
  const spaceBelow = bottomBound - summaryRect.bottom - 6;
  const spaceAbove = summaryRect.top - topBound - 6;
  const naturalHeight = panel.scrollHeight;
  const openUp = naturalHeight > spaceBelow && spaceAbove > spaceBelow;

  if (openUp) {
    panel.style.top = "auto";
    panel.style.bottom = "calc(100% + 6px)";
    panel.style.maxHeight = `${Math.max(110, Math.floor(spaceAbove))}px`;
  } else {
    panel.style.top = "calc(100% + 6px)";
    panel.style.bottom = "auto";
    panel.style.maxHeight = `${Math.max(110, Math.floor(spaceBelow))}px`;
  }

  const rect = panel.getBoundingClientRect();
  if (rect.left < margin) {
    panel.style.right = `${-Math.ceil(margin - rect.left)}px`;
  } else if (rect.right > viewportW - margin) {
    panel.style.right = `${Math.ceil(rect.right - (viewportW - margin))}px`;
  }
}

export function DropdownGuard() {
  useEffect(() => {
    function openFloatingDetails(): HTMLDetailsElement[] {
      return [...document.querySelectorAll<HTMLDetailsElement>("details[open]")].filter(
        (item) => getFloatingPanel(item) !== null,
      );
    }

    function handleToggle(event: Event) {
      const target = event.target;
      if (!(target instanceof HTMLDetailsElement)) return;
      const parts = getFloatingPanel(target);
      if (!parts) return;

      if (!target.open) {
        resetPanel(parts.panel);
        return;
      }

      for (const other of openFloatingDetails()) {
        if (other !== target && !other.querySelector("dialog[open]")) {
          other.open = false;
        }
      }
      positionPanel(target);
    }

    function handlePointerDown(event: PointerEvent) {
      if (document.querySelector("dialog[open]")) return;
      const node = event.target as Node | null;
      for (const item of openFloatingDetails()) {
        if (!node || !item.contains(node)) {
          item.open = false;
        }
      }
    }

    function handleClick(event: MouseEvent) {
      const target = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!target) return;
      const details = target.closest("details[open]");
      if (details instanceof HTMLDetailsElement && getFloatingPanel(details)) {
        details.open = false;
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
      const openList = openFloatingDetails();
      if (!openList.length) return;
      for (const item of openList) {
        const hadFocus = item.contains(document.activeElement);
        item.open = false;
        if (hadFocus) item.querySelector("summary")?.focus();
      }
    }

    function handleViewportChange() {
      for (const item of openFloatingDetails()) {
        positionPanel(item);
      }
    }

    document.addEventListener("toggle", handleToggle, true);
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("click", handleClick);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, { passive: true, capture: true });

    return () => {
      document.removeEventListener("toggle", handleToggle, true);
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("click", handleClick);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
    };
  }, []);

  return null;
}
