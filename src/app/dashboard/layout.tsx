import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";
import { AuthControls } from "@/features/auth/auth-controls";
import { Brand } from "@/components/brand";
import { DashboardNav } from "@/components/dashboard-nav";
import { DropdownGuard } from "@/components/dropdown-guard";
import { AlertsShortcut, DashboardAlertsShortcut } from "@/features/alerts/alerts-shortcut";
import { UnassignedMovementsAlert } from "@/features/alerts/unassigned-movements-alert";
import { AssistantLauncher } from "@/features/assistant/assistant-launcher";
import { isAssistantParticipant } from "@/features/assistant/server";
import { getLegalConfig } from "@/features/legal/config";
import { LegalAcceptanceGate } from "@/features/legal/legal-gate";
import { getLegalAcceptanceStatus, hasExistingUserActivity } from "@/features/legal/server";
import "./navigation.css";
import "./dropdowns.css";



export default function DashboardLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <Suspense fallback={<p role="status" className="px-6 py-10 text-sm text-[var(--muted)]">Cargando espacio personal…</p>}>
      <PrivateDashboardLayout>{children}</PrivateDashboardLayout>
    </Suspense>
  );
}

async function PrivateDashboardLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const { userId } = await auth.protect();
  const [showAssistant, legalStatus] = await Promise.all([
    isAssistantParticipant(userId),
    getLegalAcceptanceStatus(userId).catch(() => null),
  ]);

  const requiresLegalGate =
    legalStatus !== null &&
    (legalStatus.state === "needs_initial" || legalStatus.state === "needs_reconsent");

  if (requiresLegalGate) {
    const isExistingAccount =
      legalStatus.state === "needs_reconsent" ? true : await hasExistingUserActivity(userId);
    const legalConfig = getLegalConfig();

    return (
      <div className="flex min-h-screen flex-col">
        <header className="flex items-center justify-between gap-4 border-b border-[var(--line)] bg-[var(--sidebar)] px-4 py-4 sm:px-10">
          <div className="min-w-0">
            <Brand />
          </div>
          <AuthControls />
        </header>
        <main id="contenido" tabIndex={-1} className="flex-1 px-4 py-6 sm:px-10 sm:py-10">
          <LegalAcceptanceGate
            mode={legalStatus.state as "needs_initial" | "needs_reconsent"}
            isExistingAccount={isExistingAccount}
            previousVersion={legalStatus.previousVersion}
            previousAcceptedAt={legalStatus.previousAcceptedAt}
            privacyEmailDisplay={legalConfig.privacyEmail.display}
          />
        </main>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-[1600px] flex-col lg:mx-0 lg:grid lg:max-w-none lg:grid-cols-[218px_minmax(0,1fr)]">
      <DropdownGuard />
      <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-[var(--action)] focus:px-4 focus:py-3 focus:text-[var(--action-ink)]">
        Ir al contenido
      </a>
      <aside className="contents lg:sticky lg:top-0 lg:z-30 lg:flex lg:h-dvh lg:flex-col lg:border-r lg:border-[var(--line)] lg:bg-[var(--sidebar)] lg:px-3 lg:py-4">
        <div className="dashboard-mobile-header flex items-center justify-between gap-x-4 border-b border-[var(--line)] bg-[var(--sidebar)] px-4 py-4 sm:px-10 lg:border-0 lg:p-0">
          <div className="dashboard-header-brand min-w-0"><Brand /></div>
          <div className="flex items-center gap-1">
            <Suspense fallback={<AlertsShortcut />}><DashboardAlertsShortcut userId={userId} /></Suspense>
            <div className="lg:hidden"><AuthControls /></div>
          </div>
        </div>
        <DashboardNav showAssistant={showAssistant} />
        <div className="account-menu-position dashboard-desktop-account hidden lg:block">
          <AuthControls />
        </div>
      </aside>
      <main id="contenido" tabIndex={-1} className="order-1 min-w-0 flex-1 px-4 pb-12 pt-6 sm:px-10 sm:pt-9 lg:order-none lg:px-14 lg:pt-10"><Suspense fallback={null}><UnassignedMovementsAlert /></Suspense>{children}</main>
      {showAssistant && <AssistantLauncher />}
    </div>
  );
}
