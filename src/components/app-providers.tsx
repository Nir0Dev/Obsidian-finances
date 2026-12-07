"use client";

import { ClerkProvider } from "@clerk/nextjs";
import { esES } from "@clerk/localizations";
import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";

type Theme = "light" | "dark" | "system";
const ThemeContext = createContext<{ theme: Theme; setTheme: (theme: Theme) => void }>({ theme: "dark", setTheme: () => {} });
const themeKey = "obsidian-theme";

function readTheme(): Theme {
  try {
    const value = localStorage.getItem(themeKey);
    if (value === "light" || value === "system") return value;
  } catch {
    // Use the default theme when browser storage is unavailable.
  }
  return "dark";
}

function themeSnapshot() {
  const theme = readTheme();
  const light = theme === "light" || (theme === "system" && matchMedia("(prefers-color-scheme: light)").matches);
  return `${theme}:${light ? "light" : "dark"}`;
}

function subscribeTheme(notify: () => void) {
  const media = matchMedia("(prefers-color-scheme: light)");
  const update = () => {
    document.documentElement.dataset.theme = themeSnapshot().split(":")[1];
    notify();
  };
  window.addEventListener("storage", update);
  window.addEventListener("obsidian-theme-change", update);
  media.addEventListener("change", update);
  return () => {
    window.removeEventListener("storage", update);
    window.removeEventListener("obsidian-theme-change", update);
    media.removeEventListener("change", update);
  };
}

export function useTheme() {
  return useContext(ThemeContext);
}

export function AppProviders({ children }: { children: ReactNode }) {
  const snapshot = useSyncExternalStore(subscribeTheme, themeSnapshot, () => "dark:dark");
  const [theme, resolvedTheme] = snapshot.split(":") as [Theme, "light" | "dark"];
  const light = resolvedTheme === "light";

  function setTheme(value: Theme) {
    try { localStorage.setItem(themeKey, value); } catch { return; }
    window.dispatchEvent(new Event("obsidian-theme-change"));
  }

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      <ClerkProvider localization={esES} appearance={{ variables: {
        colorPrimary: light ? "#4359a5" : "#a9b7f3",
        colorPrimaryForeground: light ? "#ffffff" : "#1d2440",
        colorBackground: light ? "#ffffff" : "#1d1f29",
        colorForeground: light ? "#222633" : "#f0f1f8",
        colorMutedForeground: light ? "#596174" : "#b3b7ca",
        colorInput: light ? "#f4f5f8" : "#14151b",
        colorInputForeground: light ? "#222633" : "#f0f1f8",
        colorRing: light ? "#4359a5" : "#a9b7f3",
        fontFamily: '"IBM Plex Sans", system-ui, sans-serif',
      } }}>
        {children}
      </ClerkProvider>
    </ThemeContext.Provider>
  );
}
