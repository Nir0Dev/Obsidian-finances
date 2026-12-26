"use client";

import { Show, SignInButton, SignUpButton, UserAvatar, useClerk, useUser } from "@clerk/nextjs";
import Link from "next/link";
import { Suspense, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTheme } from "../../components/app-providers";
import { disconnectPushDevice } from "@/features/pwa/push-device";

const icons = {
  profile: "M20 21v-2a7 7 0 0 0-14 0v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  security: "m12 3 8 4v5c0 5-8 9-8 9s-8-4-8-9V7l8-4Zm-3 9 2 2 4-4",
  settings: "M4 7h16M4 12h16M4 17h16M8 5v4m8 1v4m-6 1v4",
  legal: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 0v6h6M8 13h8M8 17h5",
  logout: "M9 4H4v16h5m6-12 4 4-4 4m-7-4h11",
  chevron: "m8 14 4-4 4 4",
  light: "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
  dark: "M20.9 13a9 9 0 0 1-9.9-9.9A9 9 0 1 0 20.9 13Z",
  system: "M3 4h18v13H3V4Zm9 13v4m-4 0h8",
};

const themes = [
  { value: "light", label: "Claro" },
  { value: "dark", label: "Oscuro" },
  { value: "system", label: "Sistema" },
] as const;

function AccountIcon({ name }: { name: keyof typeof icons }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]} /></svg>;
}

function AccountMenu() {
  const { user } = useUser();
  const { openUserProfile, signOut } = useClerk();
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const email = user?.primaryEmailAddress?.emailAddress ?? "";
  const name = user?.firstName || user?.username || "Mi cuenta";

  useLayoutEffect(() => {
    if (!open) return;
    function updatePosition() {
      const triggerEl = trigger.current;
      const panel = menu.current;
      if (!triggerEl || !panel) return;

      const viewportW = window.innerWidth;
      const viewportH = window.innerHeight;
      const margin = 12;
      const desktop = viewportW >= 1024;

      panel.style.maxWidth = `${Math.max(200, viewportW - margin * 2)}px`;
      panel.style.left = desktop ? "0px" : "auto";
      panel.style.right = desktop ? "auto" : "0px";

      let bottomBound = viewportH - margin;
      if (!desktop) {
        const mobileNav = document.querySelector<HTMLElement>(".dashboard-navigation");
        if (mobileNav) bottomBound = Math.min(bottomBound, mobileNav.getBoundingClientRect().top - 8);
      }

      const triggerRect = triggerEl.getBoundingClientRect();
      const spaceAbove = triggerRect.top - margin - 8;
      const spaceBelow = bottomBound - triggerRect.bottom - 8;
      const openUp = desktop
        ? spaceAbove >= 180 || spaceAbove >= spaceBelow
        : panel.scrollHeight > spaceBelow && spaceAbove > spaceBelow;

      if (openUp) {
        panel.style.top = "auto";
        panel.style.bottom = "calc(100% + 8px)";
        panel.style.maxHeight = `${Math.max(150, Math.floor(spaceAbove))}px`;
      } else {
        panel.style.top = "calc(100% + 8px)";
        panel.style.bottom = "auto";
        panel.style.maxHeight = `${Math.max(150, Math.floor(spaceBelow))}px`;
      }

      const rect = panel.getBoundingClientRect();
      if (desktop) {
        if (rect.right > viewportW - margin) {
          panel.style.left = `${-Math.ceil(rect.right - (viewportW - margin))}px`;
        } else if (rect.left < margin) {
          panel.style.left = `${Math.ceil(margin - rect.left)}px`;
        }
      } else if (rect.left < margin) {
        panel.style.right = `${-Math.ceil(margin - rect.left)}px`;
      } else if (rect.right > viewportW - margin) {
        panel.style.right = `${Math.ceil(rect.right - (viewportW - margin))}px`;
      }
    }

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, { passive: true, capture: true });
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    function dismiss(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    if (!open) {
      event.preventDefault();
      setOpen(true);
      return;
    }
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]') ?? [])];
    if (!items.length) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (current + (event.key === "ArrowUp" ? -1 : 1) + items.length) % items.length;
    items[next].focus();
  }

  function profile(security = false) {
    setOpen(false);
    openUserProfile(security ? { __experimental_startPath: "/security" } : undefined);
  }

  async function logout() {
    setSigningOut(true);
    setError("");
    try {
      await disconnectPushDevice(true).catch(() => {});
      await signOut({ redirectUrl: "/" });
    }
    catch {
      setSigningOut(false);
      setError("No pudimos cerrar la sesión. Intentá nuevamente.");
    }
  }

  return (
    <div className="account-menu" ref={root} onKeyDown={handleKey} onBlur={event => {
      // A touch can blur the focused item before its click, with no new focus target.
      // The pointerdown listener handles taps outside the menu in that case.
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false);
    }}>
      <button ref={trigger} type="button" className="account-menu-trigger" aria-label={`Mi cuenta, ${email || name}`} aria-haspopup="menu" aria-expanded={open} aria-controls={menuId} onClick={() => setOpen(!open)}>
        <UserAvatar />
        <span className="account-menu-identity"><strong>{name}</strong><span>{email}</span></span>
        <AccountIcon name="chevron" />
      </button>
      {open && <div id={menuId} ref={menu} role="menu" aria-label="Opciones de mi cuenta" className="account-menu-panel">
        <div className="account-menu-header"><strong>Mi cuenta</strong><span>{email}</span></div>
        <button type="button" role="menuitem" onClick={() => profile()}><AccountIcon name="profile" />Perfil y datos personales</button>
        <button type="button" role="menuitem" onClick={() => profile(true)}><AccountIcon name="security" />Contraseña y seguridad</button>
        <div className="account-menu-theme" role="group" aria-label="Tema de la interfaz">
          <span>Tema</span>
          <div>
            {themes.map(option => (
              <button key={option.value} type="button" role="menuitemradio" aria-label={option.label} title={option.label} aria-checked={theme === option.value} onClick={() => setTheme(option.value)}>
                <AccountIcon name={option.value} />
              </button>
            ))}
          </div>
        </div>
        <Link href="/dashboard/settings" role="menuitem" onClick={() => setOpen(false)}><AccountIcon name="settings" />Ajustes</Link>
        <Link href="/legal" role="menuitem" onClick={() => setOpen(false)}><AccountIcon name="legal" />Legal y privacidad</Link>
        <div className="account-menu-footer"><button type="button" role="menuitem" disabled={signingOut} onClick={logout}><AccountIcon name="logout" />{signingOut ? "Cerrando sesión…" : "Cerrar sesión"}</button></div>
        {error && <p role="alert" className="account-menu-error">{error}</p>}
      </div>}
    </div>
  );
}

export function AuthControls() {
  return (
    <Suspense>
      <Show when="signed-out">
        <div className="flex items-center gap-3">
          <SignInButton><button className="text-sm text-[var(--muted)]">Ingresar</button></SignInButton>
          <SignUpButton><button className="button-secondary">Crear cuenta</button></SignUpButton>
        </div>
      </Show>
      <Show when="signed-in"><AccountMenu /></Show>
    </Suspense>
  );
}
