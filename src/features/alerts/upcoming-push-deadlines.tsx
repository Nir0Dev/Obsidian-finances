import "server-only";
import { auth } from "@clerk/nextjs/server";
import { decimalToCents } from "@/lib/money";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { alertDays, loadCurrentAlerts } from "./current-alerts-server";
import { AlertInbox, type LiveDeadline } from "./alert-inbox";

export async function UpcomingPushDeadlines() {
  const { userId } = await auth.protect();
  const { today, tomorrow } = await alertDays();
  const client = createServerSupabaseClient();
  const [alerts, cards] = await Promise.all([
    loadCurrentAlerts(userId).catch(() => null),
    client.from("credit_card_statement_totals")
      .select("id,account_id,official_total::text,paid_total::text")
      .eq("user_id", userId).eq("due_date", tomorrow).not("official_total", "is", null),
  ]);
  const live: LiveDeadline[] = [];
  for (const item of alerts?.due ?? []) {
    for (const period of item.pending.filter(p => p.due_date <= today)) {
      live.push({ key: `fixed_expense:${item.id}:${period.month}`, title: item.name,
        due: period.due_date, kind: "fixed_expense" });
    }
  }
  for (const item of alerts?.upcomingFixed ?? []) {
    for (const period of item.pending.filter(p => p.due_date === tomorrow)) {
      live.push({ key: `fixed_expense:${item.id}:${period.month}`, title: item.name,
        due: period.due_date, kind: "fixed_expense" });
    }
  }
  const names = new Map(alerts?.accounts.map(account => [account.id, account.name]));
  for (const card of cards.data ?? []) {
    if (card.official_total && decimalToCents(card.official_total) > decimalToCents(card.paid_total ?? "0")) {
      live.push({ key: `statement:${card.id}`, title: names.get(card.account_id) ?? "Tarjeta de crédito",
        due: tomorrow, kind: "statement" });
    }
  }
  return <AlertInbox key={userId} owner={userId} today={today} tomorrow={tomorrow} live={live}
    enabled={process.env.ALERT_INBOX_ENABLED !== "0"} />;
}
