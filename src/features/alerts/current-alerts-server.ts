import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import { listOwnAccounts } from "@/features/accounts/accounts";
import { listBalanceMovements } from "@/features/movements/transactions/transactions";
import { listFixedExpenses, localDay } from "@/features/planning/planning";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { summarizeCurrentAlerts } from "./current-alerts";

export function computeAlertDays(now: Date) {
  return { today: localDay(now), tomorrow: localDay(new Date(now.getTime() + 86_400_000)) };
}

export const alertDays = cache(async () => {
  await connection();
  return computeAlertDays(new Date());
});

export const loadCurrentAlerts = cache(async (userId: string) => {
  const { today, tomorrow } = await alertDays();
  const client = createServerSupabaseClient();
  const [accounts, movements, fixed] = await Promise.all([
    listOwnAccounts(client, userId),
    listBalanceMovements(client, userId),
    listFixedExpenses(client, userId, today).catch(() => null),
  ]);
  const upcomingFixed = (fixed ?? []).filter(expense => expense.pending.some(period => period.due_date === tomorrow));
  return { ...summarizeCurrentAlerts(accounts, movements, fixed, today), upcomingFixed, accounts };
});
