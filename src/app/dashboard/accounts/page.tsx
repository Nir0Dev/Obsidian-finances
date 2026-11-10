import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";
import { Surface } from "@/components/surface";
import { accountErrorMessage, listOwnAccounts, formatAccountBalance, type Account, type AccountKind } from "@/lib/accounts";
import { calculateBalances, formatMoney } from "@/lib/money";
import { listBalanceMovements, transactionErrorMessage, TransactionDataError } from "@/lib/transactions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { AccountForm } from "./account-form";
import { DeleteAccount } from "./delete-account";

const kindLabels: Record<AccountKind, string> = {
  cash: "Efectivo",
  bank: "Banco",
  wallet: "Billetera virtual",
  credit: "Crédito",
  investment: "Inversión",
};

export default function AccountsPage() {
  return (
    <Suspense fallback={<p className="text-sm text-[var(--muted)]">Cargando cuentas…</p>}>
      <AccountsContent />
    </Suspense>
  );
}

async function AccountsContent() {
  const { userId } = await auth.protect();
  let accounts: Account[] = [];
  let balances = new Map<string, bigint>();
  let loadError: string | null = null;

  try {
    const client = createServerSupabaseClient();
    const [ownAccounts, movements] = await Promise.all([listOwnAccounts(client, userId), listBalanceMovements(client, userId)]);
    accounts = ownAccounts;
    balances = calculateBalances(accounts, movements);
  } catch (error) {
    loadError = error instanceof TransactionDataError ? transactionErrorMessage(error) : accountErrorMessage(error);
  }

  return (
    <div className="mx-auto max-w-6xl">
      <header className="border-b border-[var(--line)] pb-8">
        <p className="eyebrow">TU PATRIMONIO / CUENTAS</p>
        <h1 className="mt-3 text-3xl font-medium tracking-[-0.045em] text-white sm:text-4xl">Cuentas financieras</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--muted)]">Cada cuenta muestra el saldo inicial y el saldo actual calculado con tus ingresos y gastos.</p>
      </header>

      <div className="grid gap-5 pt-8 xl:grid-cols-[minmax(0,1fr)_minmax(310px,0.8fr)]">
        <section aria-labelledby="accounts-list-title" className="min-w-0">
          <div className="mb-4 flex items-end justify-between gap-4">
            <h2 id="accounts-list-title" className="text-lg font-medium text-white">Tus cuentas</h2>
            {!loadError && <span className="text-xs tabular-nums text-[var(--subtle)]">{accounts.length} {accounts.length === 1 ? "cuenta" : "cuentas"}</span>}
          </div>
          {loadError ? (
            <Surface className="p-6"><p role="alert" className="text-sm text-[var(--negative)]">{loadError}</p></Surface>
          ) : accounts.length === 0 ? (
            <Surface className="p-8"><p className="text-sm text-white">Todavía no tenés cuentas.</p><p className="mt-2 text-sm text-[var(--muted)]">Completá el formulario para registrar tu primera cuenta.</p></Surface>
          ) : (
            <div className="space-y-3">
              {accounts.map((account) => (
                <Surface key={account.id} className="p-5 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="truncate text-base font-medium text-white">{account.name}</p>
                      <p className="mt-1 text-xs text-[var(--subtle)]">{kindLabels[account.kind] ?? account.kind} · {account.currency_code}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-[var(--subtle)]">Saldo actual</p>
                      <p className="mt-1 text-lg font-medium tabular-nums text-[var(--ink)]">{formatMoney(balances.get(account.id) ?? 0n, account.currency_code)}</p>
                      <p className="mt-1 text-xs tabular-nums text-[var(--subtle)]">Inicial: {formatAccountBalance(account.opening_balance, account.currency_code)}</p>
                    </div>
                  </div>
                  <div className="mt-5 flex flex-wrap items-start gap-5 border-t border-[var(--line)] pt-4">
                    <details className="min-w-[240px] flex-1">
                      <summary className="cursor-pointer text-xs text-[var(--muted)] hover:text-white">Editar cuenta</summary>
                      <div className="mt-4"><AccountForm key={`${account.id}:${account.name}:${account.kind}:${account.currency_code}:${account.opening_balance}`} account={account} /></div>
                    </details>
                    <DeleteAccount id={account.id} />
                  </div>
                </Surface>
              ))}
            </div>
          )}
        </section>

        <section aria-labelledby="create-account-title">
          <Surface className="p-6 sm:p-7">
            <p className="eyebrow">NUEVO REGISTRO</p>
            <h2 id="create-account-title" className="mt-3 text-lg font-medium text-white">Agregar cuenta</h2>
            <p className="mt-2 mb-6 text-xs leading-5 text-[var(--muted)]">El saldo inicial es el punto de partida para calcular el saldo actual.</p>
            <AccountForm />
          </Surface>
        </section>
      </div>
    </div>
  );
}
