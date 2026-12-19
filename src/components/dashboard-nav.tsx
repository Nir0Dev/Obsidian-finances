"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NewMovementActions } from "@/features/movements/transactions/new-movement-actions";

const primaryLinks = [
  { href: "/dashboard", label: "Inicio", icon: "M3 10l9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 21v-7h6v7" },
  { href: "/dashboard/accounts", label: "Patrimonio", icon: "M3 7h18v13H3V7Zm3 0V4h12v3m-3 6h6m-4 0v2" },
  { href: "/dashboard/transactions", label: "Movimientos", icon: "M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4" },
];

const moreLinks = [
  { href: "/dashboard/accounts/cards", label: "Tarjetas de crédito", icon: "M3 5h18v14H3zM3 10h18M6 15h5" },
  { href: "/dashboard/fixed-expenses", label: "Gastos fijos", icon: "M4 5h16v16H4zM8 3v4m8-4v4M4 10h16m-12 5 3 3 5-5" },
  { href: "/dashboard/goals", label: "Objetivos", icon: "M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5 9-9m-5 1v4h4" },
  { href: "/dashboard/categories", label: "Categorías", icon: "M3 4h7l10 10-6 6L4 10zM7 8h.01" },
];

function isCurrent(pathname: string, href: string) {
  return pathname === href || (href !== "/dashboard" && pathname.startsWith(href + "/"));
}

function DashboardLink({ item, currentHref }: {
  item: (typeof primaryLinks)[number];
  currentHref: string | undefined;
}) {
  return (
    <Link href={item.href} title={item.label}
      aria-current={item.href === currentHref ? "page" : undefined}
      className="dashboard-navigation-link">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        <path d={item.icon} />
      </svg>
      <span>{item.label}</span>
    </Link>
  );
}

export function DashboardNav() {
  const pathname = usePathname();
  const currentHref = [...primaryLinks, ...moreLinks].reduce<string | undefined>((current, { href }) =>
    isCurrent(pathname, href) && (!current || href.length > current.length) ? href : current, undefined);
  const moreIsCurrent = moreLinks.some(({ href }) => href === currentHref);

  return (
    <nav aria-label="Navegación principal" className="dashboard-navigation">
      <div className="dashboard-navigation-desktop-create">
        <NewMovementActions loadOnOpen className="dashboard-navigation-link dashboard-navigation-create button-create" />
      </div>
      <div className="dashboard-navigation-primary">
        {primaryLinks.map(item => <DashboardLink key={item.href} item={item} currentHref={currentHref} />)}
      </div>
      <div className="dashboard-navigation-secondary">
        {moreLinks.map(item => <DashboardLink key={item.href} item={item} currentHref={currentHref} />)}
      </div>
      <details key={pathname} className="dashboard-navigation-more relative" data-current={moreIsCurrent || undefined}>
        <summary className="dashboard-navigation-trigger list-none" title="Más funciones">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
            {[6, 12, 18].flatMap(y => [6, 12, 18].map(x => <circle key={x + "-" + y} cx={x} cy={y} r="1.5" />))}
          </svg>
          <span>Más<span className="sr-only"> funciones</span></span>
        </summary>
        <div className="dashboard-navigation-panel absolute">
          <p>Más funciones</p>
          <NewMovementActions loadOnOpen className="dashboard-navigation-link dashboard-navigation-create button-create" />
          {moreLinks.map(item => <DashboardLink key={item.href} item={item} currentHref={currentHref} />)}
        </div>
      </details>
    </nav>
  );
}
