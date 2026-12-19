"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { PaymentLogo } from "@/features/accounts/payment-logo";
import { positiveAmountHelp, positiveAmountPattern } from "@/components/form-feedback";
import { AppearanceFields } from "@/features/settings/appearance-fields";
import { closeDialogOnBackdropClick } from "@/lib/dialog";
import type { Category } from "@/features/categories/categories";
import { convertCents, dollarTypes } from "@/features/exchange/exchange";
import { iconChipBackground, isIconChoice } from "@/features/settings/appearance";
import { categoryIcon, SettingsIcon } from "@/features/settings/settings-icon";
import { decimalToCents, formatMoney, parsePositiveAmount } from "@/lib/money";
import type { Quote } from "@/features/exchange/exchange-server";
import { frequencyNames, months, suggestedFixedExpenseStartMonth, weekdays, type FixedExpense, type Frequency, type Goal } from "@/features/planning/planning";
import { planAction } from "./actions";

const field = "mt-1 block min-h-11 w-full rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-2";
type Choice = { id: string; name: string; currency?: string };

export function PlanForm({ plan, item, action, accounts, categories, month, payment, today, menuItem, quote }: {
  plan: "goal" | "fixed";
  item?: Goal | FixedExpense;
  action: "create" | "edit" | "pay" | "contribute" | "delete";
  accounts?: Choice[];
  categories?: Pick<Category, "id" | "name" | "kind" | "icon" | "icon_color">[];
  month?: string;
  today?: string;
  menuItem?: boolean;
  quote?: Quote | null;
  payment?: { amount: string; original: string; category: string; account: string; accountId: string; currency: string; quote: Quote | null };

}) {
  const [result, submit, pending] = useActionState(planAction, {});
  const amountId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [goalFormOpen, setGoalFormOpen] = useState(false);
  const fixed = plan === "fixed";
  const editing = action === "create" || action === "edit";
  const label = { create: fixed ? "Nuevo gasto fijo" : "Nuevo objetivo", edit: "Editar", pay: "Registrar pago", contribute: "Agregar aporte", delete: "Eliminar" }[action];
  useEffect(() => {
    if (!result.success) return;
    dialog.current?.close();
  }, [result]);

  const fixedItem = fixed ? item as FixedExpense | undefined : undefined;
  const goal = !fixed ? item as Goal | undefined : undefined;
  const [currency, setCurrency] = useState(item?.currency_code ?? "ARS");
  const [accountId, setAccountId] = useState(fixedItem?.account_id ?? goal?.account_id ?? "");
  const [categoryId, setCategoryId] = useState(fixedItem?.category_id ?? "");
  const [frequency, setFrequency] = useState<Frequency>(fixedItem?.frequency ?? "monthly");
  const [dueMonth, setDueMonth] = useState(fixedItem?.due_month ?? 1);
  const [dueDay, setDueDay] = useState(String(fixedItem?.due_day ?? 1));
  const [startMonthOverride, setStartMonthOverride] = useState<string | null>(null);
  const suggestedStartMonth = today ? suggestedFixedExpenseStartMonth(today, frequency, Number(dueDay)) : "";
  const [estimateAmount, setEstimateAmount] = useState(item?.amount ?? "");
  const selectedCategory = categories?.find(category => category.id === categoryId);
  const categoryColor = selectedCategory?.icon_color ?? "#eda100";
  const selectedAccount = accounts?.find(account => account.id === accountId);
  const accountCurrency = selectedAccount?.currency;
  const estimate = parsePositiveAmount(estimateAmount);
  const chooseCurrency = editing && (fixed || !item);
  const form = (
    <form action={submit} className="mt-4 grid gap-4">
      <input type="hidden" name="plan" value={plan} />
      <input type="hidden" name="action" value={action} />
      {item && <input type="hidden" name="id" value={item.id} />}
      {editing && <>
        <label>Nombre<input name="name" required maxLength={100} defaultValue={item?.name} placeholder={fixed ? "Alquiler" : "Viaje"} className={field} /></label>
        {item && !fixed && <input type="hidden" name="currency_code" value={item.currency_code} />}
      </>}
      {action !== "delete" && (
        <div>
          <label htmlFor={amountId}>{action === "contribute" ? "Aporte" : action === "pay" ? "Importe a debitar" : fixed ? "Importe" : "Meta"}</label>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
            <input id={amountId} name="amount" required inputMode="decimal" pattern={positiveAmountPattern} title={positiveAmountHelp}
              onChange={fixed && editing ? event => setEstimateAmount(event.target.value) : undefined}
              defaultValue={action === "contribute" ? "" : payment?.amount ?? item?.amount} placeholder="0,00" className={field} />
            {chooseCurrency ? (
              <select aria-label="Moneda" name="currency_code" className={field} value={currency}
                onChange={event => {
                  setCurrency(event.target.value as "ARS" | "USD");
                  if (!fixed) setAccountId("");
                }}>
                <option>ARS</option><option>USD</option>
              </select>
            ) : (
              <span className="mt-1 rounded-md border border-[var(--line)] px-3 py-2 text-[var(--muted)]">
                {payment?.currency ?? item?.currency_code}
              </span>
            )}
          </div>
        </div>
      )}
      {editing && !fixed && <>
        {action === "create" && <label>Ahorro inicial (opcional)
          <input name="initial_saved" inputMode="decimal" placeholder="0,00" className={field} />
        </label>}
        <label>Fecha objetivo (opcional)<input type="date" name="target_date" className={field} defaultValue={goal?.target_date ?? ""} /></label>
        <label>Cuenta para reservar (opcional)
          <select name="goal_account_id" className={field} value={accountId} onChange={event => setAccountId(event.target.value)}>
            <option value="">Objetivo independiente</option>
            {accounts?.filter(account => account.currency === currency).map(account =>
              <option key={account.id} value={account.id}>{account.name}</option>)}
          </select>
        </label>
        {accountId && <p className="text-[var(--muted)]">El ahorro se resta del disponible de la cuenta. Los movimientos se registran por separado.</p>}
        <AppearanceFields initialIcon={isIconChoice(goal?.icon) ? goal.icon : "piggy-bank"} initialColor={goal?.icon_color ?? "#9085e9"} />
      </>}
      {fixed && editing && <>
        <label>Frecuencia
          <select name="frequency" className={field} value={frequency} onChange={event => setFrequency(event.target.value as Frequency)}>
            {Object.entries(frequencyNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {frequency === "weekly" ? (
          <label>Día de la semana
            <select name="due_weekday" className={field} defaultValue={fixedItem?.due_weekday ?? 1}>
              {weekdays.map((day, i) => <option key={day} value={i + 1}>{day}</option>)}
            </select>
          </label>
        ) : (
          <div className={frequency === "yearly" ? "grid grid-cols-2 gap-2" : ""}>
            {frequency === "yearly" && <label>Mes
              <select name="due_month" className={field} value={dueMonth} onChange={event => setDueMonth(Number(event.target.value))}>
                {months.map((month, i) => <option key={month} value={i + 1}>{month}</option>)}
              </select>
            </label>}
            <label>Día del mes
              <input type="number" name="due_day" min="1" max={frequency === "yearly" ? new Date(Date.UTC(2000, dueMonth, 0)).getUTCDate() : 31}
                required className={field} value={dueDay} onChange={event => setDueDay(event.target.value)} />
            </label>
          </div>
        )}
        <label><PaymentLogo name={selectedAccount?.name ?? ""} />Método de pago<select className={field} name="account_id" required defaultValue={fixedItem?.account_id ?? ""} onChange={event => setAccountId(event.target.value)}>
          <option value="" disabled>Elegí una cuenta</option>
          {accounts?.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label>
          Categoría
          <span className="relative mt-1 block">
            {selectedCategory && (
              <span aria-hidden="true" className="pointer-events-none absolute start-2 top-1/2 z-10 grid size-7 -translate-y-1/2 place-items-center rounded-md"
                style={{ color: categoryColor, backgroundColor: iconChipBackground(categoryColor) }}>
                <SettingsIcon name={categoryIcon(selectedCategory)} className="size-4" />
              </span>
            )}
            <select className={field + (selectedCategory ? " ps-11" : "")} name="category_id" required value={categoryId}
              onChange={event => setCategoryId(event.target.value)}>
              <option value="" disabled>Elegí una categoría</option>
              {categories?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </span>
        </label>
        {accountCurrency && accountCurrency !== currency && <p className="text-[var(--muted)]">
          {quote ? estimate && "Débito estimado: " + formatMoney(convertCents(decimalToCents(estimate), currency, accountCurrency, quote.rate), accountCurrency)
            : "La conversión estará disponible cuando haya una cotización."}
        </p>}
        {action === "create" && <label>Mes de inicio<input name="start_month" type="month" min="2000-01" max="2099-12" required value={startMonthOverride ?? suggestedStartMonth} onChange={event => setStartMonthOverride(event.target.value)} className={field} /></label>}
        {action === "edit" && <p className="text-[var(--muted)]">El importe y la moneda se actualizan en los períodos pendientes; la frecuencia y el vencimiento aplican desde el próximo mes.</p>}
      </>}
      {action === "pay" && payment && <>
        <input type="hidden" name="month" value={month} />
        <input type="hidden" name="account_id" value={payment.accountId} />
        <input type="hidden" name="debit_currency" value={payment.currency} />
        <input type="hidden" name="rate" value={payment.quote?.rate} />
        <input type="hidden" name="dollar_type" value={payment.quote?.type} />
        <p>{payment.category} · {payment.account} · {payment.currency}</p>
        <p>{payment.original}</p>
        {payment.quote && <p className="text-[var(--muted)]">{dollarTypes[payment.quote.type]} · Venta ARS {Number(payment.quote.rate).toLocaleString("es-AR")} por USD{payment.quote.stale && " · Cotización desactualizada"}</p>}
        <label>Fecha de pago<input className={field} name="paid_on" type="date" required defaultValue={today} max={today} /></label>
      </>}
      {action === "delete" && <p>¿Eliminar «{item?.name}»? {fixed ? "Los pagos anteriores se conservan." : "Se perderá el progreso registrado."}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="button-primary" disabled={pending}>{pending ? "Guardando…" : editing ? "Guardar" : action === "delete" ? "Confirmar eliminación" : action === "pay" ? "Confirmar pago" : label}</button>
        <button type="button" className="button-secondary" disabled={pending} onClick={() => dialog.current?.close()}>Cancelar</button>
      </div>
      {result.error && <p role="alert" className="text-[var(--negative)]">{result.error}</p>}
    </form>
  );
  const button = action === "delete" ? "button-secondary text-[var(--negative)]" : editing && item ? "button-secondary" : "button-primary";
  return <div className="min-w-0 text-sm">
      <button type="button" className={menuItem ? "block min-h-11 w-full rounded-lg px-3 py-2 text-left hover:bg-[var(--raised)]" + (action === "delete" ? " text-[var(--negative)]" : "") : button}
        onClick={() => {
          flushSync(() => {
            if (fixed) {
              setCurrency(fixedItem?.currency_code ?? "ARS");
              setEstimateAmount(fixedItem?.amount ?? "");
              setAccountId(fixedItem?.account_id ?? "");
              setCategoryId(fixedItem?.category_id ?? "");
              setFrequency(fixedItem?.frequency ?? "monthly");
              setDueMonth(fixedItem?.due_month ?? 1);
              setDueDay(String(fixedItem?.due_day ?? 1));
              setStartMonthOverride(null);
            } else {
              setAccountId(goal?.account_id ?? "");
              setCurrency(goal?.currency_code ?? "ARS");
              setGoalFormOpen(true);
            }
          });
          dialog.current?.showModal();
        }}>{!fixed && (action === "create" || action === "contribute") ? "+ " : ""}{label}</button>
      <dialog ref={dialog} aria-label={label} onClick={closeDialogOnBackdropClick} onClose={event => {
        setGoalFormOpen(false);
        if (menuItem) {
          const menu = event.currentTarget.closest("details");
          if (menu) {
            menu.open = false;
            menu.querySelector("summary")?.focus();
          }
        }
      }}
        className="fixed inset-0 m-auto max-h-[85dvh] w-[min(92vw,32rem)] overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--panel)] p-5 text-[var(--ink)] backdrop:bg-black/60">
        <h2 className="text-xl">{label}</h2>
        {item && <p className="mt-2 [overflow-wrap:anywhere]">{item.name}</p>}
        {(fixed || goalFormOpen) && form}
      </dialog>
    {result.success && <p role="status" className="mt-2 text-[var(--positive)]">{result.success}</p>}
  </div>;
}
