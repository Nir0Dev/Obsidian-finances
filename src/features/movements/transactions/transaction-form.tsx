"use client";

import { accountOption, FinanceSelect } from "@/components/finance-select";
import { DialogSuccess } from "@/components/dialog-success";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";
import type { Account, AccountCurrency } from "@/features/accounts/accounts";
import type { Category } from "@/features/categories/categories";
import { convertCents, dollarTypes } from "@/features/exchange/exchange";
import type { Quote } from "@/features/exchange/exchange-server";
import { expenseExceedsBalance, expenseLimit, type Transaction, type TransactionKind, type TransactionState } from "@/features/movements/transactions/transactions";
import { decimalToCents, formatMoney, parsePositiveAmount } from "@/lib/money";
import { clearValidControl, FormFeedback, markInvalidControl, positiveAmountHelp, positiveAmountPattern } from "@/components/form-feedback";
import { CategoryForm } from "../../categories/category-form";
import { createTransactionAction, deleteTransactionAction, updateFixedPaymentDateAction, updateTransactionAction } from "./actions";
import { CategoryPicker } from "./category-picker";

const initial: TransactionState = { status: "idle", message: "" };
const control = "mt-2 w-full rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-2.5 text-sm text-white outline-none focus:border-white/40";
const dateInArgentina = (date: Date) => {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (type: string) => parts.find(part => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
};

export function TransactionForm({
  accounts,
  categories,
  transaction,
  balances,
  quote,
}: {
  accounts: Account[];
  categories: Category[];
  transaction?: Transaction;
  balances?: ReadonlyMap<string, bigint>;
  quote?: Quote | null;
}) {
  const [state, action] = useActionState(transaction ? updateTransactionAction : createTransactionAction, initial);
  const [kind, setKind] = useState<TransactionKind>(transaction?.kind ?? "expense");
  const [accountId, setAccountId] = useState(transaction?.account_id ?? accounts[0]?.id ?? "");
  const [categoryId, setCategoryId] = useState(transaction?.category_id ?? "");
  const [currencyOverride, setCurrencyOverride] = useState<AccountCurrency | null>(null);
  const [rawAmount, setRawAmount] = useState(transaction?.amount ?? "");
  const [creatingCategory, setCreatingCategory] = useState(false);
  const router = useRouter();
  const feedbackId = useId();
  const amountHelpId = useId();
  const balanceErrorId = useId();
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!transaction && state.status === "success") {
      form.current?.reset();
    }
  }, [transaction, state]);

  const selectableAccounts = accounts.filter(account => !transaction || account.currency_code === transaction.currency_code);
  const selectedAccount = selectableAccounts.find(account => account.id === accountId) ?? selectableAccounts[0];
  const movementCurrency: AccountCurrency = transaction
    ? (transaction.currency_code as AccountCurrency)
    : (currencyOverride ?? selectedAccount?.currency_code ?? "ARS");
  const needsConversion = Boolean(!transaction && selectedAccount && movementCurrency !== selectedAccount.currency_code);

  const parsedAmount = parsePositiveAmount(rawAmount);
  const convertedCents = needsConversion && selectedAccount && parsedAmount && quote
    ? convertCents(decimalToCents(parsedAmount), movementCurrency, selectedAccount.currency_code, quote.rate)
    : null;

  const accountBalance = selectedAccount ? balances?.get(selectedAccount.id) : undefined;
  const debitCents = needsConversion ? convertedCents : parsedAmount ? decimalToCents(parsedAmount) : null;
  const limited = kind === "expense" && selectedAccount !== undefined && selectedAccount.kind !== "credit" && accountBalance !== undefined;
  const exceedsBalance = limited && debitCents !== null
    && expenseExceedsBalance(debitCents, accountBalance, selectedAccount.id, transaction);
  const editLimit = limited && transaction ? expenseLimit(accountBalance, selectedAccount.id, transaction) : null;

  const available = categories.filter(category => category.kind === kind);
  const selectedCategory =
    available.find(category => category.id === categoryId)
    ?? (transaction?.kind === kind ? available.find(category => category.id === transaction.category_id) : undefined)
    ?? available[0];
  const canSave = accounts.length > 0 && available.length > 0 && !exceedsBalance && (!needsConversion || Boolean(quote));

  return (
    <>
      <form
        action={action}
        ref={form}
        aria-describedby={state.status === "error" ? feedbackId : undefined}
        onInvalid={markInvalidControl}
        onInput={clearValidControl}
        className="grid gap-4 sm:grid-cols-2"
      >
        <DialogSuccess state={state} />
        {transaction && <input type="hidden" name="id" value={transaction.id} />}
        <label className="block">
          <span className="text-xs text-[var(--muted)]">Tipo</span>
          <select
            className={control}
            name="kind"
            value={kind}
            onChange={event => {
              setKind(event.target.value as TransactionKind);
              setCreatingCategory(false);
            }}
          >
            <option value="expense">Gasto</option>
            <option value="income">Ingreso</option>
          </select>
        </label>

        {!transaction ? (
          <label className="block">
            <span className="text-xs text-[var(--muted)]">Moneda del movimiento</span>
            <select
              className={control}
              name="currency_code"
              value={movementCurrency}
              onChange={event => setCurrencyOverride(event.target.value as AccountCurrency)}
            >
              <option value="ARS">ARS · pesos</option>
              <option value="USD">USD · dólares</option>
            </select>
          </label>
        ) : (
          <input type="hidden" name="currency_code" value={transaction.currency_code} />
        )}

        <label className={transaction ? "block" : "block sm:col-span-2"}>
          <span className="text-xs text-[var(--muted)]">Importe ({movementCurrency})</span>
          <input
            className={control}
            name="amount"
            inputMode="decimal"
            required
            pattern={positiveAmountPattern}
            title={positiveAmountHelp}
            aria-describedby={exceedsBalance ? `${amountHelpId} ${balanceErrorId}` : amountHelpId}
            value={rawAmount}
            onChange={event => setRawAmount(event.target.value)}
            placeholder="0,00"
          />
          <span id={amountHelpId} className="mt-2 block text-xs text-[var(--subtle)]">
            Mayor que cero, hasta dos decimales y sin separadores de miles.
          </span>
        </label>

        {needsConversion && selectedAccount && (
          <div className="rounded-md border border-[var(--line)] bg-[var(--canvas)] p-3 text-xs sm:col-span-2">
            {quote ? (
              <>
                <p className="text-[var(--ink)]">
                  {convertedCents !== null && convertedCents > 0n ? (
                    <>
                      Se registrarán{" "}
                      <strong className="tabular-nums">
                        {formatMoney(convertedCents, selectedAccount.currency_code)}
                      </strong>{" "}
                      en {selectedAccount.name} ({selectedAccount.currency_code}).
                    </>
                  ) : (
                    <>
                      Se convertirá automáticamente a {selectedAccount.currency_code} al guardar en {selectedAccount.name}.
                    </>
                  )}
                </p>
                <p className="mt-1 text-[var(--muted)]">
                  Dólar {dollarTypes[quote.type].toLowerCase()} · ARS {Number(quote.rate).toLocaleString("es-AR")} por USD
                  {quote.stale ? " · Cotización desactualizada" : ""}
                </p>
              </>
            ) : (
              <p role="alert" className="text-[var(--negative)]">
                Cotización no disponible temporalmente para convertir entre ARS y USD.
              </p>
            )}
          </div>
        )}

        <div className="min-w-0">
          <FinanceSelect label="Cuenta" name="account_id" options={selectableAccounts.map(item => accountOption(item))}
            value={selectedAccount?.id ?? ""} onChange={setAccountId} required />
          {selectedAccount && accountBalance !== undefined && (
            <p aria-live="polite" className="mt-2 text-xs font-medium tabular-nums text-[var(--ink)] [overflow-wrap:anywhere]">
              Saldo total: {formatMoney(accountBalance, selectedAccount.currency_code)}
            </p>
          )}
          {selectedAccount && editLimit !== null && editLimit !== accountBalance && (
            <p className="mt-1 text-xs tabular-nums text-[var(--muted)] [overflow-wrap:anywhere]">
              Disponible sin contar este movimiento: {formatMoney(editLimit, selectedAccount.currency_code)}
            </p>
          )}
          {exceedsBalance && (
            <p id={balanceErrorId} role="alert" className="mt-2 text-xs text-[var(--negative)]">
              El importe supera el saldo de la cuenta seleccionada.
            </p>
          )}
        </div>

        <CategoryPicker
          key={kind}
          categories={available}
          value={selectedCategory?.id ?? ""}
          onChange={setCategoryId}
        />

        <label className="block">
          <span className="text-xs text-[var(--muted)]">Fecha</span>
          <input
            className={control}
            name="occurred_at"
            type="date"
            required
            defaultValue={transaction ? dateInArgentina(new Date(transaction.occurred_at)) : dateInArgentina(new Date())}
          />
        </label>

        <label className="block">
          <span className="text-xs text-[var(--muted)]">Descripción (opcional)</span>
          <input
            className={control}
            name="note"
            maxLength={240}
            defaultValue={transaction?.note ?? ""}
            placeholder="Ej. Compra semanal"
          />
        </label>

        {accounts.length === 0 && (
          <Link href="/dashboard/accounts" className="text-sm underline sm:col-span-2">
            Crear una cuenta para registrar este movimiento
          </Link>
        )}
        {available.length === 0 && (
          <div className="text-sm text-[var(--muted)] sm:col-span-2">
            <p>Necesitás una categoría de {kind === "expense" ? "gasto" : "ingreso"}.</p>
            <button
              type="button"
              className="button-create mt-2 inline-flex min-h-11 items-center gap-2 text-left underline"
              onClick={() => setCreatingCategory(true)}
            >
              Crear categoría de {kind === "expense" ? "gasto" : "ingreso"} sin salir
            </button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <Submit label={transaction ? "Guardar cambios" : "Crear movimiento"} creating={!transaction} disabled={!canSave} />
          <FormFeedback id={feedbackId} state={state} />
        </div>
      </form>
      {creatingCategory && available.length === 0 && (
        <section className="mt-6 space-y-4 border-t border-[var(--line)] pt-5" aria-label="Crear categoría sin perder el movimiento">
          <h3 className="font-medium">Nueva categoría de {kind === "expense" ? "gasto" : "ingreso"}</h3>
          <CategoryForm
            key={kind}
            initialKind={kind}
            onCreated={() => {
              router.refresh();
              setCreatingCategory(false);
            }}
          />
          <button type="button" className="min-h-11 text-sm underline" onClick={() => setCreatingCategory(false)}>
            Cancelar creación de categoría
          </button>
        </section>
      )}
    </>
  );
}

export function DeleteTransaction({ transaction, accountName, categoryName, onCancel }: { transaction: Transaction; accountName: string; categoryName: string; onCancel?: () => void }) {
  const [state, action] = useActionState(
    deleteTransactionAction,
    initial,
  );

  return (
    <form
      action={action}
      className="space-y-4 rounded-md border border-[var(--negative)]/40 bg-[var(--canvas)] p-4"
    ><DialogSuccess state={state} />
      <input type="hidden" name="id" value={transaction.id} />
      <dl className="space-y-2 text-sm [overflow-wrap:anywhere]">
        <div><dt className="text-[var(--muted)]">{transaction.kind === "income" ? "Ingreso" : "Gasto"}</dt><dd className="font-medium">{formatMoney(decimalToCents(transaction.amount), transaction.currency_code)}</dd></div>
        <div><dt className="text-[var(--muted)]">Cuenta</dt><dd>{accountName}</dd></div>
        <div><dt className="text-[var(--muted)]">Categoría</dt><dd>{categoryName}</dd></div>
        <div><dt className="text-[var(--muted)]">Fecha</dt><dd>{new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "medium" }).format(new Date(transaction.occurred_at))}</dd></div>
        {transaction.note && <div><dt className="text-[var(--muted)]">Descripción</dt><dd>{transaction.note}</dd></div>}
      </dl>
      <p className="text-sm text-[var(--muted)]">
        {transaction.fixed_expense_id
          ? "El vencimiento volverá a quedar pendiente y el saldo se recalculará."
          : "Esta eliminación no se puede deshacer. El saldo de la cuenta se recalculará."}
      </p>
      <Submit label={transaction.fixed_expense_id ? "Anular pago" : "Confirmar eliminación"} />
      {onCancel && <button type="button" className="button-secondary ml-3" onClick={onCancel}>Cancelar</button>}
      <p
        role="status"
        aria-live="polite"
        className="text-xs text-[var(--negative)]"
      >
        {state.message}
      </p>
    </form>
  );
}

export function FixedPaymentDateForm({ transaction }: { transaction: Transaction }) {
  const [state, action] = useActionState(updateFixedPaymentDateAction, initial);
  return (
    <form action={action} className="space-y-4">
      <DialogSuccess state={state} />
      <input type="hidden" name="id" value={transaction.id} />
      <label>Fecha de pago
        <input name="occurred_at" type="date" required className={control}
          defaultValue={dateInArgentina(new Date(transaction.occurred_at))} max={dateInArgentina(new Date())} />
      </label>
      <Submit label="Guardar fecha" />
      <p role="status" className="text-sm">{state.message}</p>
    </form>
  );
}

function Submit({ label, creating = false, disabled = false }: { label: string; creating?: boolean; disabled?: boolean }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending || disabled} className={`button-primary ${creating ? "button-create" : ""} disabled:opacity-60`}>{pending ? "Guardando…" : label}</button>;
}
