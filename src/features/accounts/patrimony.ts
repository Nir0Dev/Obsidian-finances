import { calculateBalances, decimalToCents, type BalanceMovement } from "../../lib/money.ts";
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

export function derivePatrimonyAccounts(ownAccounts: Account[], movements: BalanceMovement[]) {
  // Calculate all ledger entries before hiding credit accounts; card payments still debit cash/bank.
  const balances = calculateBalances(ownAccounts, movements);
  return { accounts: ownAccounts.filter(account => account.kind !== "credit"), balances };
}

export type UnassignedNet = Map<string, bigint>;

type UnassignedMovement = {
  kind: "income" | "expense" | "transfer";
  account_id: string | null;
  currency_code: string;
  amount: string;
};

const UNASSIGNED_ID = "unassigned";
const UNASSIGNED_LABEL = "Sin método de pago";

// Ingresos menos egresos de los movimientos que no tienen método de pago.
// Las transferencias se excluyen porque no son ingresos ni egresos.
export function unassignedMovementsNet(movements: UnassignedMovement[]): UnassignedNet {
  const net: UnassignedNet = new Map();
  for (const movement of movements) {
    if (movement.kind === "transfer" || movement.account_id) continue;
    const amount = decimalToCents(movement.amount);
    const delta = movement.kind === "income" ? amount : -amount;
    net.set(movement.currency_code, (net.get(movement.currency_code) ?? 0n) + delta);
  }
  return net;
}

function buildSlices(items: { id: string; name: string; balance: bigint }[]): PatrimonySummary["slices"] {
  const positives = items.filter(item => item.balance > 0n);
  const positiveTotal = positives.reduce((sum, item) => sum + item.balance, 0n);
  let cumulative = 0n;
  return positives.map(item => {
    const startBp = positiveTotal ? Number(cumulative * 10000n / positiveTotal) : 0;
    cumulative += item.balance;
    const endBp = positiveTotal ? Number(cumulative * 10000n / positiveTotal) : 0;
    return { ...item, startBp, endBp };
  });
}

export function summarizeConvertedPatrimony(
  accounts: Account[],
  balances: Map<string, bigint>,
  targetCurrency: "ARS" | "USD",
  rate: string,
  unassigned: UnassignedNet = new Map(),
): PatrimonySummary {
  const hasMultipleCurrencies = new Set([
    ...accounts.map(account => account.currency_code),
    ...unassigned.keys(),
  ]).size > 1;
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

  let unassignedConverted = 0n;
  for (const [currency, net] of unassigned) {
    subtotals.set(currency, (subtotals.get(currency) ?? 0n) + net);
    unassignedConverted += convertCents(net, currency, targetCurrency, rate);
  }

  let total = 0n;
  for (const [currency, subtotal] of subtotals) {
    total += convertCents(subtotal, currency, targetCurrency, rate);
  }

  const items = converted.map(({ account, name, balance }) => ({ id: account.id, name, balance }));
  if (unassignedConverted > 0n) {
    items.push({ id: UNASSIGNED_ID, name: UNASSIGNED_LABEL, balance: unassignedConverted });
  }

  return {
    currency: targetCurrency,
    total,
    negativeCount: converted.filter(item => item.rawBalance < 0n).length + (unassignedConverted < 0n ? 1 : 0),
    slices: buildSlices(items),
  };
}

export function summarizePatrimony(
  accounts: Account[],
  balances: Map<string, bigint>,
  unassigned: UnassignedNet = new Map(),
): PatrimonySummary[] {
  const groups = new Map<string, { id: string; name: string; balance: bigint }[]>();

  for (const account of accounts) {
    const balance = balances.get(account.id);
    if (balance === undefined) throw new Error("Falta el saldo de una cuenta");
    const group = groups.get(account.currency_code) ?? [];
    group.push({ id: account.id, name: account.name, balance });
    groups.set(account.currency_code, group);
  }

  for (const [currency, net] of unassigned) {
    if (net === 0n) continue;
    const group = groups.get(currency) ?? [];
    group.push({ id: UNASSIGNED_ID, name: UNASSIGNED_LABEL, balance: net });
    groups.set(currency, group);
  }

  return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([currency, group]) => ({
    currency,
    total: group.reduce((sum, item) => sum + item.balance, 0n),
    negativeCount: group.filter(item => item.balance < 0n).length,
    slices: buildSlices(group),
  }));
}
