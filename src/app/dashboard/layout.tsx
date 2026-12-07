import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";
import { AuthControls } from "@/components/auth-controls";
import { Brand } from "@/components/brand";
import { DashboardNav } from "@/components/dashboard-nav";
import { UnassignedMovementsAlert } from "@/components/unassigned-movements-alert";
import "./navigation.css";



export default function DashboardLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <Suspense fallback={<p role="status" className="px-6 py-10 text-sm text-[var(--muted)]">Cargando espacio personal…</p>}>
      <PrivateDashboardLayout>{children}</PrivateDashboardLayout>
    </Suspense>
  );
}

async function PrivateDashboardLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  await auth.protect();

  return (
    <div className="mx-auto min-h-screen max-w-[1600px] lg:grid lg:grid-cols-[238px_minmax(0,1fr)]">
      <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-[var(--action)] focus:px-4 focus:py-3 focus:text-[var(--action-ink)]">
        Ir al contenido
      </a>
      <aside className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 border-b border-[var(--line)] bg-[var(--sidebar)] px-4 py-4 sm:px-10 lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:items-stretch lg:border-b-0 lg:border-r lg:px-6 lg:py-6">
        <div className="min-w-0"><Brand /></div>
        <div className="account-menu-position">
          <AuthControls />
        </div>
        <DashboardNav />
      </aside>
      <main id="contenido" tabIndex={-1} className="min-w-0 px-4 pb-12 pt-6 sm:px-10 sm:pt-9 lg:px-14 lg:pt-10"><Suspense fallback={null}><UnassignedMovementsAlert /></Suspense>{children}</main>
    </div>
  );
}
