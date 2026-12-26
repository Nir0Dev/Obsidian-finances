import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Brand } from "../../components/brand";
import { LEGAL_DOCUMENTS } from "@/features/legal/config";

export function AccessShell({ label, intro, children }: {
  label: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="access-shell flex min-h-svh flex-col">
      <header className="mx-auto flex w-full max-w-6xl justify-center px-4 py-6 sm:px-10">
        <Brand large />
      </header>
      <main aria-label={label} className="flex min-w-0 flex-1 items-center justify-center px-4 pb-10 pt-4 sm:px-6 sm:pb-14">
        <div className="flex w-full min-w-0 max-w-md flex-col items-center">
          {intro}
          <Suspense fallback={<p role="status" className="py-8 text-sm text-[var(--muted)]">Cargando acceso…</p>}>
            {children}
          </Suspense>
        </div>
      </main>
      <footer className="border-t border-[var(--line)]/60 px-4 py-5 text-center text-xs text-[var(--subtle)] sm:text-sm">
        <p>Obsidian Finances · Finanzas personales gratuitas para mayores de 18 años</p>
        <nav aria-label="Documentación legal y privacidad" className="mt-2.5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-[var(--muted)]">
          <Link href="/legal" className="underline hover:text-[var(--ink)]">
            Centro legal
          </Link>
          {LEGAL_DOCUMENTS.map((doc) => (
            <Link key={doc.slug} href={doc.href} className="underline hover:text-[var(--ink)]">
              {doc.shortTitle}
            </Link>
          ))}
        </nav>
      </footer>
    </div>
  );
}
