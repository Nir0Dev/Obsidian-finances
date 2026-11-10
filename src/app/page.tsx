import Link from "next/link";
import { AuthControls } from "@/components/auth-controls";
import { Brand } from "@/components/brand";
import { Surface } from "@/components/surface";

export default function Home() {
  return (
    <div className="min-h-screen overflow-hidden">
      <header className="mx-auto flex max-w-7xl items-center justify-between px-6 py-7 sm:px-10">
        <Brand />
        <div className="flex items-center gap-4 sm:gap-6">
          <Link className="text-xs text-[var(--muted)] transition hover:text-white sm:text-sm" href="/dashboard">
            Ver demo <span aria-hidden="true">↗</span>
          </Link>
          <AuthControls />
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl items-center gap-14 px-6 pb-20 pt-16 sm:px-10 lg:grid-cols-[1fr_0.9fr] lg:gap-20 lg:pb-28 lg:pt-28">
        <section className="max-w-2xl">
          <p className="eyebrow mb-7">FINANZAS PERSONALES · PROTOTIPO</p>
          <h1 className="text-5xl font-medium leading-[1.05] tracking-[-0.06em] text-white sm:text-6xl lg:text-7xl">
            Claridad para<br />
            <span className="text-[var(--muted)]">cada decisión.</span>
          </h1>
          <p className="mt-8 max-w-lg text-base leading-8 text-[var(--muted)] sm:text-lg">
            Un espacio tranquilo para entender lo que entra, lo que sale y lo que querés construir.
            Esta primera versión es una exploración visual con datos ficticios.
          </p>
          <div className="mt-10 flex flex-wrap items-center gap-5">
            <Link className="button-primary" href="/dashboard">Explorar dashboard <span aria-hidden="true">↗</span></Link>
            <span className="text-xs text-[var(--subtle)]">Demo pública · sin registro</span>
          </div>
        </section>

        <Surface className="relative overflow-hidden p-7 sm:p-9">
          <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-white/[0.035] blur-3xl" />
          <div className="relative flex items-center justify-between border-b border-[var(--line)] pb-6">
            <div>
              <p className="eyebrow">VISTA DE EJEMPLO</p>
              <h2 className="mt-2 text-xl font-medium text-white">Tu dinero, en perspectiva</h2>
            </div>
            <span className="text-xs text-[var(--subtle)]">01 / 03</span>
          </div>
          <div className="relative py-9">
            <p className="text-sm text-[var(--muted)]">Balance disponible</p>
            <p className="mt-2 text-4xl font-medium tracking-[-0.05em] tabular-nums text-white sm:text-5xl">$ 1.284.500</p>
            <p className="mt-3 text-xs text-[var(--subtle)]">ARS · cifra ficticia</p>
          </div>
          <div className="relative grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-[var(--line)] bg-[var(--raised)] p-5">
              <p className="text-xs text-[var(--muted)]">Ingresos del mes</p>
              <p className="mt-3 text-xl font-medium tabular-nums text-[var(--positive)]">+$ 840.000</p>
            </div>
            <div className="rounded-lg border border-[var(--line)] bg-[var(--raised)] p-5">
              <p className="text-xs text-[var(--muted)]">Gastos del mes</p>
              <p className="mt-3 text-xl font-medium tabular-nums text-[var(--negative)]">−$ 326.400</p>
            </div>
          </div>
          <div className="relative mt-7 flex items-center justify-between border-t border-[var(--line)] pt-5 text-xs text-[var(--subtle)]">
            <span>Un panorama, sin ruido.</span><span aria-hidden="true">✦</span>
          </div>
        </Surface>
      </main>

      <footer className="mx-auto flex max-w-7xl flex-wrap justify-between gap-3 border-t border-[var(--line)] px-6 py-7 text-xs text-[var(--subtle)] sm:px-10">
        <span>Obsidian Finances 2.0</span><span>Prototipo para portfolio · datos ilustrativos</span>
      </footer>
    </div>
  );
}
