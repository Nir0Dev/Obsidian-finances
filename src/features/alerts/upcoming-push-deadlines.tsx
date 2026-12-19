import "server-only";
import { auth } from "@clerk/nextjs/server";
import { isPushEnabled } from "@/features/push/config";
import Link from "next/link";
import { Surface } from "@/components/surface";
import { decimalToCents } from "@/lib/money";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { alertDays, loadCurrentAlerts } from "./current-alerts-server";

export async function UpcomingPushDeadlines() {
  if (!isPushEnabled()) return null;
  const { userId } = await auth.protect();
  const { tomorrow } = alertDays();
  const client = createServerSupabaseClient();
  const [alerts, cards] = await Promise.all([
    loadCurrentAlerts(userId).catch(() => null),
    client.from("credit_card_statement_totals")
      .select("account_id,official_total::text,paid_total::text")
      .eq("user_id", userId).eq("due_date", tomorrow).not("official_total", "is", null),
  ]);
  const fixed = alerts?.upcomingFixed ?? [];
  const cardNames = new Map(alerts?.accounts.filter(account => account.kind === "credit").map(account => [account.id, account.name]));
  const cardIds = new Set(
    (cards.data ?? [])
      .filter(row => row.official_total && decimalToCents(row.official_total) > decimalToCents(row.paid_total ?? "0"))
      .map(row => row.account_id),
  );
  const names = [...cardIds].flatMap(id => {
    const name = cardNames.get(id);
    return name ? [{ id, name }] : [];
  });

  if (fixed.length === 0 && names.length === 0) return null;
  return (
    <Surface className="mb-5 grid gap-4 p-5 sm:p-6">
      <h2 className="text-lg">Vencen mañana</h2>
      {fixed.length > 0 && (
        <div>
          <h3 className="text-sm font-medium">Gastos fijos</h3>
          <ul className="my-2 list-inside list-disc text-sm [overflow-wrap:anywhere]">
            {fixed.map(item => <li key={item.id}>{item.name}</li>)}
          </ul>
          <Link className="button-secondary" href="/dashboard/fixed-expenses">Revisar gastos fijos</Link>
        </div>
      )}
      {names.length > 0 && (
        <div>
          <h3 className="text-sm font-medium">Tarjetas de crédito</h3>
          <ul className="my-2 list-inside list-disc text-sm [overflow-wrap:anywhere]">
            {names.map(item => <li key={item.id}>{item.name}</li>)}
          </ul>
          <Link className="button-secondary" href="/dashboard/accounts/cards">Revisar tarjetas</Link>
        </div>
      )}
    </Surface>
  );
}
