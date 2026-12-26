"use client";

import { Show } from "@clerk/nextjs";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "@/components/app-providers";
import { LEGAL_DOCUMENTS } from "./config";

const themeIcons = {
  light:
    "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
  dark: "M20.9 13a9 9 0 0 1-9.9-9.9A9 9 0 1 0 20.9 13Z",
  system: "M3 4h18v13H3V4Zm9 13v4m-4 0h8",
} as const;

const themeOptions = [
  { value: "light", label: "Tema claro" },
  { value: "dark", label: "Tema oscuro" },
  { value: "system", label: "Tema del sistema" },
] as const;

export function LegalThemeToggle() {
  const { theme, setTheme } = useTheme();
  return (
    <div className="legal-theme-toggle legal-no-print" role="group" aria-label="Tema visual">
      {themeOptions.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-label={option.label}
          title={option.label}
          aria-pressed={theme === option.value}
          onClick={() => setTheme(option.value)}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="size-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d={themeIcons[option.value]} />
          </svg>
        </button>
      ))}
    </div>
  );
}

export function LegalHeaderActions() {
  return (
    <div className="legal-no-print flex items-center gap-2 sm:gap-3">
      <LegalThemeToggle />
      <Show when="signed-in">
        <Link href="/dashboard" className="button-primary min-h-10 px-4 py-2 text-xs sm:text-sm">
          Volver a tu espacio
        </Link>
      </Show>
      <Show when="signed-out">
        <Link href="/sign-in" className="button-secondary min-h-10 px-4 py-2 text-xs sm:text-sm">
          Ingresar
        </Link>
        <Link
          href="/sign-up"
          className="button-primary hidden min-h-10 px-4 py-2 text-xs sm:inline-flex sm:text-sm"
        >
          Crear cuenta
        </Link>
      </Show>
    </div>
  );
}

export function LegalNavPills() {
  const pathname = usePathname();
  const items = [
    { href: "/legal", label: "Centro legal" },
    ...LEGAL_DOCUMENTS.map((doc) => ({ href: doc.href, label: doc.shortTitle })),
  ];

  return (
    <nav aria-label="Documentos legales" className="legal-nav-scroll legal-no-print">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={pathname === item.href ? "page" : undefined}
          className="legal-nav-pill"
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

export function PrintLegalButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="button-secondary legal-no-print min-h-10 px-4 py-2 text-xs sm:text-sm"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="size-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z" />
      </svg>
      Imprimir o guardar PDF
    </button>
  );
}
