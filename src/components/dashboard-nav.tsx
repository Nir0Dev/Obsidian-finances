"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NewMovementActions } from "@/features/movements/transactions/new-movement-actions";

const alerts = { href: "/dashboard/alerts", label: "Alertas", icon: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21a2.5 2.5 0 0 0 4 0" };

const primaryLinks = [
  { href: "/dashboard", label: "Inicio", icon: "M3 10h7V3H3v7Zm11 11h7v-7h-7v7ZM3 21h7v-7H3v7Zm11-11h7V3h-7v7Z" },
  { href: "/dashboard/accounts", label: "Patrimonio", icon: "M3 7h18v13H3V7Zm3 0V4h12v3m-3 6h6m-4 0v2" },
  alerts,
];

const activityLinks = [
  { href: "/dashboard/transactions", label: "Movimientos", icon: "M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4" },
  { href: "/dashboard/fixed-expenses", label: "Gastos fijos", icon: "M4 5h16v16H4zM8 3v4m8-4v4M4 10h16m-12 5 3 3 5-5" },
  { href: "/dashboard/goals", label: "Objetivos", icon: "M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5 9-9m-5 1v4h4" },
];

function DashboardLink({ item, className = "" }: {
  item: (typeof primaryLinks)[number];
  className?: string;
}) {
  const pathname = usePathname();
  const current = pathname === item.href ||
    (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`));

  return (
    <Link href={item.href} title={item.label} aria-current={current ? "page" : undefined}
      className={`dashboard-navigation-link text-[var(--muted)] ${className}`}>
      <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
        <path d={item.icon} />
      </svg>
      <span>{item.label}</span>
    </Link>
  );
}

export function MobileAlertsLink() {
  return <DashboardLink item={alerts} className="mobile-alerts-link lg:hidden" />;
}

export function DashboardNav() {
  return (
    <nav aria-label="Navegación principal" className="dashboard-navigation">
      <NewMovementActions loadOnOpen className="dashboard-navigation-link dashboard-navigation-create button-create" />
      {primaryLinks.map(item => <DashboardLink key={item.href} item={item} className={item === alerts ? "desktop-alerts-link" : ""} />)}
      <div aria-hidden="true" className="dashboard-navigation-divider" />
      {activityLinks.map(item => <DashboardLink key={item.href} item={item} />)}
    </nav>
  );
}
