import { convertCents } from "../exchange/exchange.ts";
import type { Account } from "./accounts.ts";

export type PatrimonySummary = {
  currency: string;
  total: bigint;
  negativeCount: number;
  slices: {
    id: string;
    name: string;
    balance: bigint;
    startBp: number;
    endBp: number;
  }[];
};

export function summarizeConvertedPatrimony(
  accounts: Account[],
  balances: Map<string, bigint>,
  targetCurrency: "ARS" | "USD",
  rate: string,
): PatrimonySummary {
  const hasMultipleCurrencies = new Set(accounts.map(account => account.currency_code)).size > 1;
  const subtotals = new Map<string, bigint>();
  const converted = accounts.map((account) => {
    const rawBalance = balances.get(account.id);
    if (rawBalance === undefined) throw new Error("Falta el saldo de una cuenta");
    subtotals.set(account.currency_code, (subtotals.get(account.currency_code) ?? 0n) + rawBalance);
    const balance = convertCents(rawBalance, account.currency_code, targetCurrency, rate);
    const name = hasMultipleCurrencies && account.currency_code !== targetCurrency
      ? `${account.name} (${account.currency_code})`
      : account.name;
    return { account, balance, rawBalance, name };
  });

  let total = 0n;
  for (const [currency, subtotal] of subtotals) {
    total += convertCents(subtotal, currency, targetCurrency, rate);
  }
  const positives = converted.filter(item => item.balance > 0n);
  const positiveTotal = positives.reduce((sum, item) => sum + item.balance, 0n);
  let cumulative = 0n;

  const slices = positives.map(({ account, name, balance }) => {
    const startBp = positiveTotal ? Number(cumulative * 10000n / positiveTotal) : 0;
    cumulative += balance;
    const endBp = positiveTotal ? Number(cumulative * 10000n / positiveTotal) : 0;
    return { id: account.id, name, balance, startBp, endBp };
  });

  return {
    currency: targetCurrency,
    total,
    negativeCount: converted.filter(item => item.rawBalance < 0n).length,
    slices,
  };
}

export function summarizePatrimony(
  accounts: Account[],
  balances: Map<string, bigint>,
): PatrimonySummary[] {
  const groups = new Map<string, { account: Account; balance: bigint }[]>();

  for (const account of accounts) {
    const balance = balances.get(account.id);
    if (balance === undefined) throw new Error("Falta el saldo de una cuenta");

    const group = groups.get(account.currency_code) ?? [];
    group.push({ account, balance });
    groups.set(account.currency_code, group);
  }

  return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([currency, group]) => {
    const total = group.reduce((sum, item) => sum + item.balance, 0n);
    const positives = group.filter(item => item.balance > 0n);
    const positiveTotal = positives.reduce((sum, item) => sum + item.balance, 0n);
    let cumulative = 0n;

    const slices = positives.map(({ account, balance }) => {
      const startBp = Number(cumulative * 10000n / positiveTotal);
      cumulative += balance;
      const endBp = Number(cumulative * 10000n / positiveTotal);
      return { id: account.id, name: account.name, balance, startBp, endBp };
    });

    return {
      currency,
      total,
      negativeCount: group.filter(item => item.balance < 0n).length,
      slices,
    };
  });
}