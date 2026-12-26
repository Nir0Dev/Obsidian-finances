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
      <ClerkProvider
        localization={{
          ...esES,
          signUp: {
            ...esES.signUp,
            legalConsent: {
              ...esES.signUp?.legalConsent,
              checkbox: {
                ...esES.signUp?.legalConsent?.checkbox,
                label__termsOfServiceAndPrivacyPolicy:
                  "Acepto los {{termsOfServiceLink||Términos y condiciones}} y declaro haber leído la {{privacyPolicyLink||Política de privacidad}}",
              },
            },
          },
        }}
        appearance={{
          options: {
            termsPageUrl: "/legal/terminos",
            privacyPageUrl: "/legal/privacidad",
            helpPageUrl: "/legal",
          },
          variables: {
            colorPrimary: light ? "#4359a5" : "#c084fc",
            colorPrimaryForeground: light ? "#ffffff" : "#190c29",
            colorBackground: light ? "#ffffff" : "#15151c",
            colorForeground: light ? "#222633" : "#ffffff",
            colorMutedForeground: light ? "#596174" : "#ababba",
            colorInput: light ? "#f4f5f8" : "#0b0b0f",
            colorInputForeground: light ? "#222633" : "#ffffff",
            colorRing: light ? "#4359a5" : "#c084fc",
            borderRadius: "0.875rem",
            fontFamily: 'var(--font-inter), system-ui, sans-serif',
          },
        }}
      >
        {children}
      </ClerkProvider>
    </ThemeContext.Provider>
  );
}
