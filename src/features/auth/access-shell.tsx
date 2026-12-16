import { Suspense, type ReactNode } from "react";
import { Brand } from "../../components/brand";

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
      <footer className="px-4 py-5 text-center text-sm text-[var(--subtle)]">Obsidian Finances · Finanzas personales</footer>
    </div>
  );
}
