import type { SupabaseClient } from "@supabase/supabase-js";

type Plan = { id: string; name: string; currency_code: "ARS" | "USD"; amount: string };
export type Frequency = "monthly" | "weekly" | "yearly";
export const frequencyNames = { monthly: "Mensual", weekly: "Semanal", yearly: "Anual" };
export const weekdays = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
export const months = Array.from({ length: 12 }, (_, i) =>
  new Intl.DateTimeFormat("es-AR", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2000, i, 1))));

export type FixedExpense = Plan & { due_day: number; frequency: Frequency; due_weekday: number | null; due_month: number | null; schedule_from: string | null; start_month: string; account_id: string | null; category_id: string | null };
export type Goal = Plan & {
  saved: string;
  target_date: string | null;
  icon: string;
  icon_color: string;
  account_id: string | null;
};

export function localDay(now = new Date()) {
  return new Date(now.getTime() - 3 * 3600000).toISOString().slice(0, 10);
}

export function dueDate(today: string, day: number) {
  const [year, month] = today.split("-").map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return today.slice(0, 8) + String(Math.min(last, day)).padStart(2, "0");
}

export function suggestedFixedExpenseStartMonth(today: string, frequency: Frequency, day: number) {
  const currentMonth = today.slice(0, 7);
  if (frequency !== "monthly" || !Number.isInteger(day) || day < 1 || day > 31 || dueDate(today, day) >= today) return currentMonth;
  const [year, month] = currentMonth.split("-").map(Number);
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 7);
}

export function nextScheduledDue(plan: FixedExpense, from: string) {
  const start = [plan.start_month, plan.schedule_from ?? "", from].sort().at(-1)!;
  const date = new Date(start);
  if (plan.frequency === "weekly" && plan.due_weekday) {
    const offset = (plan.due_weekday - (date.getUTCDay() || 7) + 7) % 7;
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  }
  const month = start.slice(0, 8) + "01";
  if (plan.frequency === "yearly" && plan.due_month) {
    const suffix = "-" + String(plan.due_month).padStart(2, "0") + "-01";
    const year = date.getUTCFullYear();
    const due = dueDate(year + suffix, plan.due_day);
    return due >= start ? due : dueDate((year + 1) + suffix, plan.due_day);
  }
  const due = dueDate(month, plan.due_day);
  if (due >= start) return due;
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + 1);
  return dueDate(date.toISOString().slice(0, 10), plan.due_day);
}

export type FixedPeriod = { expense_id: string; month: string; due_date: string; amount: string; currency_code: "ARS" | "USD" };

export async function listFixedExpenses(client: SupabaseClient, user: string, today: string) {
  const sync = await client.rpc("sync_fixed_expense_periods");
  if (sync.error) throw sync.error;
  const [plans, periods, payments] = await Promise.all([
    client.from("fixed_expenses").select("id,name,currency_code,amount::text,due_day,start_month,account_id,category_id,frequency,due_weekday,due_month,schedule_from").eq("user_id", user).order("due_day").order("name"),
    listPeriods(client, user),
    listPayments(client, user),
  ]);
  if (plans.error) throw plans.error;
  const month = today.slice(0, 8) + "01";
  const byExpense = new Map<string, FixedPeriod[]>();
  for (const period of periods) {
    const entries = byExpense.get(period.expense_id) ?? [];
    entries.push(period);
    byExpense.set(period.expense_id, entries);
  }
  return (plans.data as FixedExpense[]).map(plan => {
    const entries = byExpense.get(plan.id) ?? [];
    const current = entries.filter(period => period.due_date.startsWith(month.slice(0, 7)));
    const pending = entries.filter(period => !payments.has(plan.id + period.month));
    return {
      ...plan, current, pending,
      paidAt: current.length > 0 && current.every(period => payments.has(plan.id + period.month))
        ? current.map(period => payments.get(plan.id + period.month)!).sort().at(-1)
        : undefined,
      due: pending[0]?.due_date ?? current.at(-1)?.due_date ?? nextScheduledDue(plan, today),
      overdue: pending.filter(period => period.due_date < today),
    };
  });
}

export function nextFixedExpense(expenses: (FixedExpense & { pending: FixedPeriod[] })[], today: string) {
  const month = today.slice(0, 8) + "01";
  const nextDate = new Date(month);
  nextDate.setUTCMonth(nextDate.getUTCMonth() + 1);
  const nextMonth = nextDate.toISOString().slice(0, 10);
  return expenses.map(item => {
    const next = item.pending.find(period => period.due_date >= today);
    return {
      name: item.name, due: next?.due_date ?? nextScheduledDue(item, nextMonth),
      amount: next?.amount ?? item.amount, currency: next?.currency_code ?? item.currency_code,
    };
  }).sort((a, b) => a.due.localeCompare(b.due))[0];
}

async function listPeriods(client: SupabaseClient, user: string) {
  const rows: FixedPeriod[] = [];
  for (let start = 0; ; start += 500) {
    const { data, error } = await client.from("fixed_expense_periods")
      .select("expense_id,month,due_date,amount::text,currency_code")
      .eq("user_id", user).order("month").order("expense_id").range(start, start + 499);
    if (error) throw error;
    rows.push(...data as FixedPeriod[]);
    if (data.length < 500) return rows;
  }
}

async function listPayments(client: SupabaseClient, user: string) {
  const payments = new Map<string, string>();
  for (let start = 0; ; start += 500) {
    const { data, error } = await client.from("transactions")
      .select("fixed_expense_id,fixed_month,occurred_at").eq("user_id", user)
      .not("fixed_expense_id", "is", null).order("id").range(start, start + 499);
    if (error) throw error;
    for (const row of data) payments.set(row.fixed_expense_id + row.fixed_month, localDay(new Date(row.occurred_at)));
    if (data.length < 500) return payments;
  }
}

export async function listGoals(client: SupabaseClient, user: string) {
  const { data, error } = await client.from("savings_goals")
    .select("id,name,currency_code,amount::text,saved::text,target_date,icon,icon_color,account_id").eq("user_id", user).order("target_date").order("name");
  if (error) throw error;
  return data as Goal[];
}
