import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import { listOwnAccounts } from "@/features/accounts/accounts";
import { listBalanceMovements } from "@/features/movements/transactions/transactions";
import { listFixedExpenses, localDay } from "@/features/planning/planning";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { summarizeCurrentAlerts } from "./current-alerts";

export const loadCurrentAlerts = cache(async (userId: string) => {
  await connection();
  const today = localDay();
  const client = createServerSupabaseClient();
  const [accounts, movements, fixed] = await Promise.all([
    listOwnAccounts(client, userId),
    listBalanceMovements(client, userId),
    listFixedExpenses(client, userId, today).catch(() => null),
  ]);
  return summarizeCurrentAlerts(accounts, movements, fixed, today);
});
