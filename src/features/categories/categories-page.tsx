import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { Suspense } from "react";
import { RetryLoad } from "@/components/retry-load";
import { Surface } from "@/components/surface";
import { categoryErrorMessage, listOwnCategories, type Category } from "@/features/categories/categories";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { CategoryActions } from "./category-actions";
import { CategoryGroup } from "./category-group";

export default function CategoriesPage() {
  return <Suspense fallback={<p role="status" className="text-sm text-[var(--muted)]">Cargando categorías…</p>}><CategoriesContent /></Suspense>;
}

async function CategoriesContent() {
  const { userId } = await auth.protect();
  let categories: Category[] = [];
  let error: string | null = null;
  try { categories = await listOwnCategories(createServerSupabaseClient(), userId); }
  catch (cause) { error = categoryErrorMessage(cause); }
  return (
    <div className="mx-auto max-w-6xl">
      <header className="border-b border-[var(--line)] pb-5 sm:pb-6">
        <h1 className="text-2xl text-[var(--ink)] sm:text-3xl">Categorías</h1>
        <p className="mt-3 text-sm text-[var(--muted)]">Organizá tus ingresos y gastos.</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {!error && <CategoryActions />}
          <Link href="/dashboard/settings" className="inline-flex min-h-11 items-center text-sm text-[var(--action)] underline hover:text-[var(--action-hover)]">Ir a Ajustes</Link>
        </div>
      </header>
      <section aria-labelledby="categories-title" className="pt-6">
        <h2 id="categories-title" className="sr-only">Tus categorías</h2>
        {error ? (
          <Surface className="p-5 sm:p-6">
            <p role="alert" className="text-sm text-[var(--negative)]">{error}</p>
            <RetryLoad />
          </Surface>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            <CategoryGroup title="Egresos" kind="expense" categories={categories} />
            <CategoryGroup title="Ingresos" kind="income" categories={categories} />
          </div>
        )}
      </section>
    </div>
  );
}
