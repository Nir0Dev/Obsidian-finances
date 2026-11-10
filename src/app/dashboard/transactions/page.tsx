import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";
import Link from "next/link";
import { Surface } from "@/components/surface";
import { accountErrorMessage, listOwnAccounts, type Account } from "@/lib/accounts";
import { categoryErrorMessage, listOwnCategories, type Category } from "@/lib/categories";
import { decimalToCents, formatMoney } from "@/lib/money";
import { listOwnTransactions, transactionErrorMessage, type Transaction } from "@/lib/transactions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { TransactionForm, DeleteTransaction } from "./transaction-form";

export default function TransactionsPage() {
  return <Suspense fallback={<p className="text-sm text-[var(--muted)]">Cargando movimientos…</p>}><TransactionsContent /></Suspense>;
}

async function TransactionsContent() {
  const { userId } = await auth.protect();
  let accounts: Account[] = [], categories: Category[] = [], transactions: Transaction[] = [];
  let error: string | null = null;
  try {
    const client = createServerSupabaseClient();
    [accounts, categories, transactions] = await Promise.all([listOwnAccounts(client, userId), listOwnCategories(client, userId), listOwnTransactions(client, userId)]);
  } catch (cause) {
    error = cause instanceof Error && cause.message.includes("cuentas") ? accountErrorMessage(cause) : cause instanceof Error && cause.message.includes("categorías") ? categoryErrorMessage(cause) : transactionErrorMessage(cause);
  }
  const names = new Map(accounts.map(account => [account.id, account.name]));
  const categoryNames = new Map(categories.map(category => [category.id, category.name]));
  return <div className="mx-auto max-w-6xl">
    <header className="border-b border-[var(--line)] pb-8"><p className="eyebrow">TU PATRIMONIO / MOVIMIENTOS</p><h1 className="mt-3 text-3xl font-medium tracking-[-0.045em] text-white sm:text-4xl">Ingresos y gastos</h1><p className="mt-3 text-sm text-[var(--muted)]">Registrá movimientos en tus cuentas. La moneda se toma de cada cuenta.</p></header>
    <div className="grid gap-5 pt-8 xl:grid-cols-[minmax(0,1fr)_minmax(310px,0.8fr)]">
      <section className="min-w-0"><h2 className="mb-4 text-lg font-medium text-white">Movimientos recientes</h2>
        {error ? <Surface className="p-6"><p role="alert" className="text-sm text-[var(--negative)]">{error}</p></Surface> : transactions.length === 0 ? <Surface className="p-8"><p className="text-sm text-white">Todavía no tenés movimientos.</p><p className="mt-2 text-sm text-[var(--muted)]">Creá una cuenta y una categoría para empezar.</p></Surface> : <div className="space-y-3">{transactions.map(transaction => <Surface key={transaction.id} className="p-5"><div className="flex flex-wrap justify-between gap-4"><div><p className="font-medium text-white">{categoryNames.get(transaction.category_id) ?? "Categoría"}</p><p className="mt-1 text-xs text-[var(--muted)]">{names.get(transaction.account_id) ?? "Cuenta"} · {new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "medium" }).format(new Date(transaction.occurred_at))}</p>{transaction.note && <p className="mt-2 text-xs text-[var(--subtle)]">{transaction.note}</p>}</div><p className={`text-lg font-medium tabular-nums ${transaction.kind === "income" ? "text-[var(--positive)]" : "text-[var(--ink)]"}`}>{transaction.kind === "income" ? "+" : "−"}{formatMoney(decimalToCents(transaction.amount), transaction.currency_code)}</p></div><div className="mt-4 flex flex-wrap gap-6 border-t border-[var(--line)] pt-4"><details className="min-w-48 flex-1"><summary className="cursor-pointer text-xs text-[var(--muted)]">Editar movimiento</summary><div className="mt-4"><TransactionForm transaction={transaction} accounts={accounts} categories={categories} /></div></details><DeleteTransaction id={transaction.id} /></div></Surface>)}</div>}
        {!error && transactions.length === 100 && <p className="mt-4 text-xs text-[var(--muted)]">Se muestran los 100 movimientos más recientes. El saldo considera todos los movimientos.</p>}
      </section>
      <section><Surface className="p-6 sm:p-7"><p className="eyebrow">NUEVO REGISTRO</p><h2 className="mb-3 mt-3 text-lg font-medium text-white">Agregar movimiento</h2><p className="mb-6 text-xs text-[var(--muted)]">{accounts.length === 0 ? <Link href="/dashboard/accounts" className="underline">Primero creá una cuenta</Link> : categories.length === 0 ? <Link href="/dashboard/categories" className="underline">Primero creá una categoría</Link> : "Importes positivos, con hasta dos decimales."}</p><TransactionForm accounts={accounts} categories={categories} /></Surface></section>
    </div>
  </div>;
}
