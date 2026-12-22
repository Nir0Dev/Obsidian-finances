"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { parseAccountId } from "@/features/accounts/accounts";
import { isIconChoice, isIconColor } from "@/features/settings/appearance";
import { centsToDecimal, decimalToCents, parsePositiveAmount } from "@/lib/money";
import { getDollarType, getQuote } from "@/features/exchange/exchange-server";
import { localDay } from "@/features/planning/planning";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createServiceSupabaseClient } from "@/lib/supabase/service";

type Result = { error?: string; success?: string };

export async function planAction(_: Result, form: FormData): Promise<Result> {
  const { userId } = await auth.protect();
  const kind = form.get("plan");
  if (kind !== "fixed" && kind !== "goal") return { error: "Plan inválido." };
  const table = kind === "fixed" ? "fixed_expenses" : "savings_goals";
  const action = form.get("action");
  const id = parseAccountId(form.get("id"));
  if (action !== "create" && !id) return { error: "Registro inválido." };
  const amount = parsePositiveAmount(form.get("amount"));
  let message = "Cambios guardados.";
  try {
    const client = createServerSupabaseClient();
    if (action === "delete" && id) {
      const { error } = await client.from(table).delete().eq("user_id", userId).eq("id", id).select("id").single();
      if (error) throw error;
      message = "Registro eliminado.";
    } else if (kind === "fixed" && action === "pay" && id) {
      const today = localDay();
      const month = form.get("month");
      const date = form.get("paid_on");
      const validDate = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
        && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
      const expectedDebit = parsePositiveAmount(form.get("expected_debit"));
      if (!validDate(month) || !validDate(date) || date > today || !expectedDebit) return { error: "Revisá la fecha de pago y volvé a abrir el formulario." };
      if (month.slice(0, 7) > today.slice(0, 7)) return { error: "Ese período todavía no está disponible para pagar." };
      const { data: plan, error } = await client.from("fixed_expenses")
        .select("account_id,category_id").eq("user_id", userId).eq("id", id).single();
      if (error) throw error;
      if (!plan.account_id || !plan.category_id) return { error: "Asigná una cuenta y una categoría al gasto." };
      const [account, period] = await Promise.all([
        client.from("accounts").select("currency_code").eq("user_id", userId).eq("id", plan.account_id).single(),
        client.from("fixed_expense_periods").select("currency_code").eq("user_id", userId).eq("expense_id", id).eq("month", month).single(),
      ]);
      if (account.error || period.error) throw account.error ?? period.error;
      if (form.get("account_id") !== plan.account_id || form.get("debit_currency") !== account.data.currency_code) {
        return { error: "Cambió el método de pago. Actualizá la página antes de confirmar." };
      }
      const needsRate = account.data.currency_code !== period.data.currency_code;
      const quote = needsRate ? await getQuote(await getDollarType(client, userId)) : null;
      if (needsRate && !quote) return { error: "No hay una cotización disponible para convertir el pago." };
      if (quote && (form.get("rate") !== quote.rate || form.get("dollar_type") !== quote.type)) {
        revalidatePath("/dashboard/fixed-expenses");
        return { error: "Cambió la cotización. Volvé a abrir el pago para revisar el importe." };
      }
      const payment = await createServiceSupabaseClient().rpc("record_fixed_expense_payment", {
        p_owner: userId, p_id: id, p_month: month, p_date: date, p_expected_debit: expectedDebit, p_account: plan.account_id,
        p_currency: account.data.currency_code, p_rate: quote?.rate ?? null,
        p_dollar_type: quote?.type ?? null, p_quote_at: quote?.updatedAt ?? null,
      });
      if (payment.error?.code === "23505" || payment.error?.code === "P0001") return { error: "Cambió el período pendiente. Actualizá la página." };
      if (payment.error) throw payment.error;
      message = "Pago registrado como gasto.";
    } else if (kind === "goal" && action === "contribute" && id) {
      if (!amount) return { error: "Ingresá un aporte válido." };
      const { data, error } = await client.from("savings_goals").select("saved::text,amount::text").eq("user_id", userId).eq("id", id).single();
      if (error) throw error;
      const total = decimalToCents(data.saved) + decimalToCents(amount);
      if (total > decimalToCents(data.amount)) return { error: "El aporte supera el importe pendiente." };
      const update = await client.from("savings_goals").update({ saved: centsToDecimal(total) })
        .eq("id", id).eq("user_id", userId).eq("saved", data.saved).select("id").single();
      if (update.error?.code === "P0001") return { error: "La cuenta no tiene saldo disponible para este aporte." };
      if (update.error) return { error: "No se pudo sumar el aporte. Actualizá la página y revisá el progreso." };
      message = "Aporte registrado.";
    } else if (action === "create" || action === "edit") {
      const name = String(form.get("name") ?? "").trim();
      const currency_code = form.get("currency_code");
      if (!name || name.length > 100 || !amount || (currency_code !== "ARS" && currency_code !== "USD")) {
        return { error: "Revisá el nombre, el importe y la moneda." };
      }
      const due_day = Number(form.get("due_day"));
      const target_date = form.get("target_date") || null;
      if (target_date && (typeof target_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(target_date))) return { error: "Fecha inválida." };
      if (kind === "fixed") {
        const frequency = form.get("frequency");
        if (frequency !== "monthly" && frequency !== "weekly" && frequency !== "yearly") return { error: "Elegí una frecuencia válida." };
        const due_weekday = frequency === "weekly" ? Number(form.get("due_weekday")) : null;
        const due_month = frequency === "yearly" ? Number(form.get("due_month")) : null;
        const day = frequency === "weekly" ? 1 : due_day;
        if (due_weekday !== null && (!Number.isInteger(due_weekday) || due_weekday < 1 || due_weekday > 7)) return { error: "Elegí un día de la semana." };
        if (due_month !== null && (!Number.isInteger(due_month) || due_month < 1 || due_month > 12)) return { error: "Elegí un mes válido." };
        const limit = due_month === null ? 31 : new Date(Date.UTC(2000, due_month, 0)).getUTCDate();
        if (!Number.isInteger(day) || day < 1 || day > limit) return { error: "Elegí un día válido para el vencimiento." };
        const account_id = parseAccountId(form.get("account_id"));
        const category_id = parseAccountId(form.get("category_id"));
        const start = form.get("start_month");
        if (!account_id || !category_id) return { error: "Elegí una cuenta y una categoría de gasto." };
        if (action === "create" && (typeof start !== "string" || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(start))) return { error: "Elegí un mes de inicio válido." };
        const result = action === "edit"
          ? await client.rpc("edit_fixed_expense_schedule", { p_id: id, p_name: name, p_amount: amount, p_currency: currency_code, p_day: day, p_account: account_id, p_category: category_id, p_frequency: frequency, p_weekday: due_weekday, p_due_month: due_month })
          : await client.from("fixed_expenses").insert({ name, amount, currency_code, due_day: day, frequency, due_weekday, due_month, account_id, category_id, start_month: start + "-01", user_id: userId });
        if (result.error) throw result.error;
        revalidatePath("/dashboard", "layout");
        return { success: message };
      }
      const icon = form.get("icon");
      const icon_color = form.get("icon_color");
      if (!isIconChoice(icon) || !isIconColor(icon_color)) return { error: "Elegí un icono y un color válidos." };
      const account = form.get("goal_account_id");
      const account_id = parseAccountId(account);
      if (account && !account_id) return { error: "Elegí una cuenta válida." };
      const initial = String(form.get("initial_saved") ?? "").trim();
      const saved = !initial || /^0+(?:[.,]0{1,2})?$/.test(initial) ? "0" : parsePositiveAmount(initial);
      if (!saved || decimalToCents(saved) > decimalToCents(amount)) return { error: "El ahorro inicial debe estar entre cero y el monto objetivo." };
      const values = { name, amount, target_date, icon, icon_color, account_id };
      const result = action === "edit"
        ? await client.from(table).update(values).eq("user_id", userId).eq("id", id).select("id").single()
        : await client.from(table).insert({ ...values, saved, currency_code, user_id: userId });
      if (result.error?.code === "P0001") return { error: "La cuenta no tiene saldo disponible para esta reserva." };
      if (result.error?.code === "23503") return { error: "Elegí una cuenta propia en la moneda del objetivo." };
      if (result.error?.code === "23514") return { error: "Revisá el importe. La meta debe cubrir lo que ya ahorraste." };
      if (result.error) throw result.error;
    } else return { error: "Acción inválida." };
  } catch {
    return { error: "No se pudo guardar. Actualizá la página y volvé a intentar." };
  }
  revalidatePath("/dashboard", "layout");
  return { success: message };
}
