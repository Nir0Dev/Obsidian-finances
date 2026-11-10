import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";
import { Surface } from "@/components/surface";
import { categoryErrorMessage, listOwnCategories, type Category } from "@/lib/categories";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { CategoryForm, DeleteCategory } from "./category-form";

export default function CategoriesPage() {
  return <Suspense fallback={<p className="text-sm text-[var(--muted)]">Cargando categorías…</p>}><CategoriesContent /></Suspense>;
}

async function CategoriesContent() {
  const { userId } = await auth.protect();
  let categories: Category[] = [];
  let error: string | null = null;
  try { categories = await listOwnCategories(createServerSupabaseClient(), userId); }
  catch (cause) { error = categoryErrorMessage(cause); }
  return <div className="mx-auto max-w-6xl">
    <header className="border-b border-[var(--line)] pb-8"><p className="eyebrow">TU PATRIMONIO / CATEGORÍAS</p><h1 className="mt-3 text-3xl font-medium tracking-[-0.045em] text-white sm:text-4xl">Categorías</h1><p className="mt-3 text-sm text-[var(--muted)]">Organizá tus ingresos y gastos. Cada categoría es privada.</p></header>
    <div className="grid gap-5 pt-8 xl:grid-cols-[minmax(0,1fr)_minmax(310px,0.8fr)]">
      <section className="min-w-0"><h2 className="mb-4 text-lg font-medium text-white">Tus categorías</h2>
        {error ? <Surface className="p-6"><p role="alert" className="text-sm text-[var(--negative)]">{error}</p></Surface> : categories.length === 0 ? <Surface className="p-8"><p className="text-sm text-white">Todavía no tenés categorías.</p><p className="mt-2 text-sm text-[var(--muted)]">Creá una para registrar tu primer movimiento.</p></Surface> : <div className="space-y-3">{categories.map(category => <Surface key={category.id} className="p-5"><div className="flex justify-between gap-4"><p className="font-medium text-white">{category.name}</p><span className="text-xs text-[var(--muted)]">{category.kind === "income" ? "Ingreso" : "Gasto"}</span></div><div className="mt-4 flex flex-wrap gap-6 border-t border-[var(--line)] pt-4"><details className="min-w-48 flex-1"><summary className="cursor-pointer text-xs text-[var(--muted)]">Editar nombre</summary><div className="mt-4"><CategoryForm category={category} /></div></details><DeleteCategory id={category.id} /></div></Surface>)}</div>}
      </section>
      <section><Surface className="p-6 sm:p-7"><p className="eyebrow">NUEVO REGISTRO</p><h2 className="mb-6 mt-3 text-lg font-medium text-white">Agregar categoría</h2><CategoryForm /></Surface></section>
    </div>
  </div>;
}
