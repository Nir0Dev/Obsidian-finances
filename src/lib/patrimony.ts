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