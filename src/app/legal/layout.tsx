import Link from "next/link";
import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { Brand } from "@/components/brand";
import { buildPrivacyMailto, getLegalConfig, LEGAL_DOCUMENTS } from "@/features/legal/config";
import { LegalHeaderActions, LegalNavPills } from "@/features/legal/legal-controls";
import "./legal.css";

export const metadata: Metadata = {
  title: {
    default: "Centro legal y de privacidad — Obsidian Finances",
    template: "%s — Obsidian Finances",
  },
  description:
    "Términos y condiciones, Política de privacidad, Política de cookies y transparencia del asistente con IA de Obsidian Finances.",
};

export default function LegalLayout({ children }: Readonly<{ children: ReactNode }>) {
  const config = getLegalConfig();
  const mailto = buildPrivacyMailto(config, "Consulta de privacidad — Obsidian Finances");

  return (
    <div className="legal-shell">
      <a
        href="#contenido-legal"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-[var(--action)] focus:px-4 focus:py-3 focus:text-[var(--action-ink)]"
      >
        Ir al contenido
      </a>
      <header className="legal-header">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-3.5 sm:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <Brand />
            </div>
            <Suspense fallback={null}>
              <LegalHeaderActions />
            </Suspense>
          </div>
          <Suspense fallback={null}>
            <LegalNavPills />
          </Suspense>
        </div>
      </header>

      <main id="contenido-legal" tabIndex={-1} className="flex-1">
        {children}
      </main>

      <footer className="legal-no-print border-t border-[var(--line)] bg-[var(--sidebar)]">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-6 text-sm text-[var(--muted)] sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div>
            <p className="font-medium text-[var(--ink)]">Obsidian Finances · Centro legal y de privacidad</p>
            <p className="mt-1 text-xs text-[var(--subtle)]">
              Documentación accesible sin sesión activa. Contacto de privacidad:{" "}
              {mailto ? (
                <a href={mailto} className="text-[var(--action)] underline">
                  {config.privacyEmail.display}
                </a>
              ) : (
                <span>{config.privacyEmail.display}</span>
              )}
            </p>
          </div>
          <nav aria-label="Enlaces legales del pie" className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
            <Link href="/legal" className="hover:text-[var(--ink)]">
              Centro legal
            </Link>
            {LEGAL_DOCUMENTS.map((doc) => (
              <Link key={doc.slug} href={doc.href} className="hover:text-[var(--ink)]">
                {doc.shortTitle}
              </Link>
            ))}
          </nav>
        </div>
      </footer>
    </div>
  );
}
