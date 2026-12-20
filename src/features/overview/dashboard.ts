import type { Account } from "../accounts/accounts.ts";
import { convertCents } from "../exchange/exchange.ts";
import { decimalToCents } from "../../lib/money.ts";
import type { listBalanceMovements, MonthlyMovement } from "../movements/transactions/transactions.ts";
import type { Category } from "../categories/categories.ts";

export type CurrencySummary = {
    currency: string;
    balance: bigint;
    income: bigint;
    expense: bigint;
};

export function summarizeDashboard(
    accounts: Account[],
    balances: Map<string, bigint>,
    monthlyMovements: MonthlyMovement[],
    unassigned: Map<string, bigint> = new Map(),
): CurrencySummary[] {
    const byCurrency = new Map<string, CurrencySummary>();

    for (const account of accounts) {
        // Credit belongs to the card ledger, not to the cash available on Inicio.
        if (account.kind === "credit") continue;
        const balance = balances.get(account.id);
        if (balance === undefined) throw new Error("Falta el saldo de una cuenta");

        const summary = byCurrency.get(account.currency_code) ?? {
            currency: account.currency_code,
            balance: 0n,
            income: 0n,
            expense: 0n,
        };

        summary.balance += balance;
        byCurrency.set(account.currency_code, summary);
    }

    for (const [currency, net] of unassigned) {
        if (net === 0n) continue;
        const summary = byCurrency.get(currency) ?? { currency, balance: 0n, income: 0n, expense: 0n };
        summary.balance += net;
        byCurrency.set(currency, summary);
    }

    for (const movement of monthlyMovements) {
        const summary = byCurrency.get(movement.currency_code) ?? { currency: movement.currency_code, balance: 0n, income: 0n, expense: 0n };
        byCurrency.set(movement.currency_code, summary);

        const amount = decimalToCents(movement.amount);
        if (amount <= 0n) throw new Error("Importe inválido");

        if (movement.kind === "income") summary.income += amount;
        else summary.expense += amount;
    }

    return [...byCurrency.values()].sort((a, b) =>
        a.currency.localeCompare(b.currency),
    );
}

export type CategoryExpense = {
    id: string;
    name: string;
    currency: string;
    amount: bigint;
};

export function summarizeExpensesByCategory(
    categories: Category[],
    monthlyMovements: MonthlyMovement[],
    kind: "income" | "expense" = "expense",
): CategoryExpense[] {
    const names = new Map(
        categories
            .filter((category) => category.kind === kind)
            .map((category) => [category.id, category.name]),
    );
    const totals = new Map<string, CategoryExpense>();

    for (const movement of monthlyMovements) {
        if (movement.kind !== kind) continue;

        const name = names.get(movement.category_id);
        if (!name) throw new Error("Gasto con categoría inexistente");

        const amount = decimalToCents(movement.amount);
        if (amount <= 0n) throw new Error("Gasto con importe inválido");

        const key = `${movement.currency_code}:${movement.category_id}`;
        const current = totals.get(key);

        totals.set(key, {
            id: movement.category_id,
            name,
            currency: movement.currency_code,
            amount: (current?.amount ?? 0n) + amount,
        });
    }

    return [...totals.values()].sort(
        (a, b) =>
            a.currency.localeCompare(b.currency) ||
            (a.amount > b.amount ? -1 : a.amount < b.amount ? 1 : 0) ||
            a.name.localeCompare(b.name),
    );
}

export function consolidateCurrentBalance(
  summaries: readonly Pick<CurrencySummary, "currency" | "balance">[],
  currency: "ARS" | "USD",
  rate: string | null,
): bigint | null {
  let total = 0n;
  for (const summary of summaries) {
    if (summary.balance === 0n) continue;
    if (summary.currency === currency) {
      total += summary.balance;
      continue;
    }
    if (!isUsableRate(rate)) return null;
    total += convertCents(summary.balance, summary.currency, currency, rate);
  }
  return total;
}

function isUsableRate(rate: string | null): rate is string {
  return !!rate && /^\d{1,10}(?:\.\d{1,8})?$/.test(rate) && Number(rate) > 0;
}

type TrendMovement = Awaited<ReturnType<typeof listBalanceMovements>>[number];

export function getDailyTrendMovements(
  movements: TrendMovement[],
  month: { from: string; to: string },
) {
  const start = Date.parse(month.from);
  const end = Date.parse(month.to);
  return movements.filter(movement => {
    const time = Date.parse(movement.occurred_at);
    return movement.kind !== "transfer" && time >= start && time < end;
  });
}

export type DailyTrendPoint = Pick<TrendMovement, "kind" | "occurred_at"> & { cents: bigint };

export function consolidateDailyTrend(
  movements: readonly TrendMovement[],
  currency: "ARS" | "USD",
  rate: string | null,
): DailyTrendPoint[] | null {
  const points: DailyTrendPoint[] = [];
  for (const movement of movements) {
    const cents = decimalToCents(movement.amount);
    if (movement.currency_code === currency) {
      points.push({ kind: movement.kind, occurred_at: movement.occurred_at, cents });
    } else {
      if (!isUsableRate(rate)) return null;
      points.push({ kind: movement.kind, occurred_at: movement.occurred_at, cents: convertCents(cents, movement.currency_code, currency, rate) });
    }
  }
  return points;
}
