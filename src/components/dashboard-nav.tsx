"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NewMovementActions } from "@/app/dashboard/transactions/new-movement-actions";

const navigation = [
  { href: "/dashboard", label: "Resumen", icon: "M3 10h7V3H3v7Zm11 11h7v-7h-7v7ZM3 21h7v-7H3v7Zm11-11h7V3h-7v7Z" },
  { href: "/dashboard/accounts", label: "Patrimonio", icon: "M3 7h18v13H3V7Zm3 0V4h12v3m-3 6h6m-4 0v2" },
  { href: "/dashboard/transactions", label: "Movimientos", icon: "M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4" },
];

export function DashboardNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Navegación principal"
      className="dashboard-navigation"
    >
      <NewMovementActions loadOnOpen className="dashboard-navigation-link dashboard-navigation-create button-create" />
      {navigation.map((item) => {
        const current =
          item.href === "/dashboard"
            ? pathname === item.href
            : pathname === item.href ||
              pathname.startsWith(`${item.href}/`);

        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={current ? "page" : undefined}
            className="dashboard-navigation-link text-[var(--muted)]"
          >
            <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0">
              <path d={item.icon} />
            </svg>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
