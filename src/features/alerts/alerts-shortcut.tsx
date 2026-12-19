import Link from "next/link";
import { loadCurrentAlerts } from "./current-alerts-server";

export function AlertsShortcut({ count = null }: { count?: number | null }) {
  const label = count === null ? "Alertas" : count === 1 ? "Alertas: 1 pendiente" : "Alertas: " + count + " pendientes";
  return (
    <Link href="/dashboard/alerts" className="dashboard-alerts-shortcut" aria-label={label} title={label}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21a2.5 2.5 0 0 0 4 0" />
      </svg>
      {count !== null && count > 0 && <span aria-hidden="true">{count > 99 ? "99+" : count}</span>}
    </Link>
  );
}

export async function DashboardAlertsShortcut({ userId }: { userId: string }) {
  const alerts = await loadCurrentAlerts(userId).catch(() => null);
  return <AlertsShortcut count={alerts?.count ?? null} />;
}
