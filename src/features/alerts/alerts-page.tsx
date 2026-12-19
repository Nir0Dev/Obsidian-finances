import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { Suspense } from "react";
import { RetryLoad } from "@/components/retry-load";
import { Surface } from "@/components/surface";
import { formatMoney } from "@/lib/money";
import { loadCurrentAlerts } from "./current-alerts-server";
import { UpcomingPushDeadlines } from "./upcoming-push-deadlines";
import { PushBanner } from "@/features/pwa/push-banner";

export default function AlertsPage() {
  return (
    <div className="mx-auto max-w-6xl">
      <header className="mb-6 border-b border-[var(--line)] pb-5">
        <h1 id="alerts-title" className="text-2xl sm:text-3xl">Alertas</h1>
      </header>
      <Suspense><DevicePushBanner /></Suspense>
      <Suspense><UpcomingPushDeadlines /></Suspense>
      <Suspense fallback={<p role="status">Consultando alertas…</p>}>
        <CurrentAlerts />
      </Suspense>
    </div>
  );
}

async function DevicePushBanner() {
  const { userId } = await auth.protect();
  return <PushBanner key={userId} userId={userId} />;
}

async function CurrentAlerts() {
  const { userId } = await auth.protect();
  const alerts = await loadCurrentAlerts(userId).catch(() => null);
  if (!alerts) {
    return (
      <Surface className="p-6">
        <p role="alert" className="text-[var(--negative)]">No pudimos consultar tus alertas.</p>
        <RetryLoad />
      </Surface>
    );
  }

  const { due, pending, negative, count } = alerts;
  if (count === 0) {
    return (
      <Surface className="p-8 text-center">
        <svg aria-hidden="true" viewBox="0 0 24 24" className="mx-auto mb-3 size-9 text-[var(--positive)]" fill="none" stroke="currentColor" strokeWidth="1.6">
          <circle cx="12" cy="12" r="10" /><path d="m7 12 3 3 7-7" />
        </svg>
        <h2 className="text-lg">No tenés alertas pendientes</h2>
      </Surface>
    );
  }

  return (
    <div className="grid gap-5">
      {due === null && <p role="status" className="text-sm text-[var(--muted)]">No pudimos consultar los vencimientos de gastos fijos.</p>}
      {due && due.length > 0 && (
        <Surface className="p-5 sm:p-6">
          <h2 className="text-lg">Gastos fijos por pagar</h2>
          {due.map(item => (
            <p key={item.id} className="my-3 text-sm [overflow-wrap:anywhere]">
              {item.name} · {item.overdue.length > 1 ? item.overdue.length + " atrasos" : item.overdue.length === 1 ? "Atrasado desde " + item.overdue[0].due_date.split("-").reverse().join("/") : "Vence hoy"}
            </p>
          ))}
          <Link className="button-secondary" href="/dashboard/fixed-expenses">Revisar gastos fijos</Link>
        </Surface>
      )}
      {pending > 0 && (
        <Surface className="flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
          <div>
            <h2 className="text-lg"><span className="tabular-nums text-[var(--info)]">{pending}</span> {pending === 1 ? "movimiento" : "movimientos"} sin método de pago</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">Asigná la cuenta que falta en cada movimiento.</p>
          </div>
          <Link className="button-primary" href="/dashboard/transactions?metodo=sin-asignar">Revisar movimientos</Link>
        </Surface>
      )}
      {negative.length > 0 && (
        <Surface className="p-5 sm:p-6">
          <h2 className="text-lg">Cuentas con saldo negativo</h2>
          <ul className="mt-3 divide-y divide-[var(--line)]">
            {negative.map(account => (
              <li key={account.id}>
                <Link href={`/dashboard/accounts?moneda=${account.currency}`} className="flex flex-wrap items-center gap-3 py-4 text-sm">
                  <span className="min-w-0 flex-[1_1_10rem] [overflow-wrap:anywhere]">{account.name}</span>
                  <span className="tabular-nums text-[var(--negative)] [overflow-wrap:anywhere]">{formatMoney(account.balance, account.currency)}</span>
                  <span aria-hidden="true" className="text-[var(--action)]">→</span>
                </Link>
              </li>
            ))}
          </ul>
        </Surface>
      )}
    </div>
  );
}
