import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { Suspense } from "react";
import { AuthControls } from "@/components/auth-controls";
import { Brand } from "@/components/brand";

const navigation = [
  { href: "/dashboard", label: "Resumen", number: "01" },
  { href: "/dashboard/accounts", label: "Cuentas", number: "02" },
  { href: "/dashboard/categories", label: "Categorías", number: "03" },
  { href: "/dashboard/transactions", label: "Movimientos", number: "04" },
  { href: "/dashboard#presupuesto", label: "Presupuesto", number: "05" },
];

export default function DashboardLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <Suspense fallback={<div className="px-6 py-10 text-sm text-[var(--muted)]">Cargando espacio personal…</div>}>
      <PrivateDashboardLayout>{children}</PrivateDashboardLayout>
    </Suspense>
  );
}

async function PrivateDashboardLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  await auth.protect();

  return (
    <div className="mx-auto min-h-screen max-w-[1600px] lg:grid lg:grid-cols-[238px_minmax(0,1fr)]">
      <aside className="border-b border-[var(--line)] px-6 py-6 sm:px-10 lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:border-b-0 lg:border-r lg:px-6 lg:py-8">
        <Brand />
        <div className="mt-8 hidden lg:block">
          <p className="eyebrow px-3">ESPACIO PERSONAL</p>
        </div>
        <nav aria-label="Dashboard" className="mt-7 flex gap-1 overflow-x-auto lg:mt-5 lg:flex-col">
          {navigation.map((item) => (
            <Link key={item.href} className="flex shrink-0 items-center gap-3 rounded-md px-3 py-2.5 text-sm text-[var(--muted)] transition hover:bg-white/[0.05] hover:text-white" href={item.href}>
              <span className="text-[10px] tabular-nums text-[var(--subtle)]">{item.number}</span>{item.label}
            </Link>
          ))}
        </nav>
        <div className="mt-5 border-t border-[var(--line)] pt-5 lg:mt-auto lg:pt-6">
          <AuthControls />
          <p className="eyebrow mt-6">RESUMEN DEMO</p>
          <p className="mt-2 text-xs leading-5 text-[var(--subtle)]">El resumen usa datos ficticios. Cuentas, categorías y movimientos se guardan en Supabase.</p>
          <Link className="mt-5 inline-block text-xs text-[var(--muted)] hover:text-white" href="/">← Volver al inicio</Link>
        </div>
      </aside>
      <main className="min-w-0 px-6 pb-16 pt-9 sm:px-10 lg:px-14 lg:pt-12">{children}</main>
    </div>
  );
}
