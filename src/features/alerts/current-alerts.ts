import type { Account } from "../accounts/accounts.ts";
import type { listBalanceMovements } from "../movements/transactions/transactions.ts";
import type { listFixedExpenses } from "../planning/planning.ts";
import { calculateBalances } from "../../lib/money.ts";

export function summarizeCurrentAlerts(
  accounts: readonly Account[],
  movements: Awaited<ReturnType<typeof listBalanceMovements>>,
  fixed: Awaited<ReturnType<typeof listFixedExpenses>> | null,
  today: string,
) {
  const due = fixed?.filter(item => item.pending.some(period => period.due_date <= today)) ?? null;
  const pending = movements.filter(item => item.kind !== "transfer" && !item.account_id).length;
  const balances = calculateBalances([...accounts], movements);
  const negative = accounts.filter(account => account.kind !== "credit").flatMap(({ id, name, currency_code }) => {
    const balance = balances.get(id);
    return balance !== undefined && balance < 0n ? [{ id, name, currency: currency_code, balance }] : [];
  });
  return { due, pending, negative, count: due === null ? null : due.length + pending + negative.length };
}
