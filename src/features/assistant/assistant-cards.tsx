"use client";

import { useState } from "react";
import { decimalToCents } from "@/lib/money";
import { PaymentLogo } from "@/features/accounts/payment-logo";
import { paymentProvider } from "@/features/accounts/payment-providers";
import type {
  AccountChoiceCard,
  AggregateCard,
  AssistantCard,
  BalancesCard,
  CreditCardsCard,
  FixedExpensesCard,
  GoalsCard,
  MovementCard,
  MovementsCard,
} from "./cards";
import { formatChatMoney } from "./replies";
import type { AssistantChatOptions } from "./server";

type AssistantCardsProps = {
  cards: AssistantCard[];
  messageId: string;
  compact?: boolean;
  latestMovementCardMsgId?: Map<string, string>;
  chatOptions?: AssistantChatOptions;
  undoneIds?: Set<string>;
  disabled?: boolean;
  onCorrectMovement?: (input: { transactionId: string; categoryId?: string; accountId?: string }) => void;
  onUndoMovement?: (transactionId: string) => void;
  choiceMessageId?: string;
  onChooseAccount?: (choice: { accountId: string; name: string; currency: string }) => void;
  onCancelChoice?: () => void;
};

const LIST_PREVIEW_LIMIT = 5;

function formatAmount(decimal: string, currency: "ARS" | "USD"): string {
  try {
    return formatChatMoney(decimalToCents(decimal), currency);
  } catch {
    return `${currency === "USD" ? "US$" : "$"} ${decimal}`;
  }
}

function formatShortDate(dateISO: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) return dateISO;
  const [, month, day] = dateISO.split("-");
  return `${day}/${month}`;
}

function ExpandToggle({
  total,
  expanded,
  onToggle,
}: {
  total: number;
  expanded: boolean;
  onToggle: () => void;
}) {
  if (total <= LIST_PREVIEW_LIMIT) return null;
  const hiddenCount = total - LIST_PREVIEW_LIMIT;
  return (
    <button
      type="button"
      onClick={onToggle}
      className="mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--canvas)] px-3 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--action)] hover:bg-[var(--raised)]"
    >
      {expanded ? "Ver menos" : `Ver más (${hiddenCount} más)`}
    </button>
  );
}

function MovementCardView({
  card,
  compact = false,
  isLatestForTransaction,
  chatOptions,
  undoneIds,
  disabled,
  onCorrectMovement,
  onUndoMovement,
}: {
  card: MovementCard;
  compact?: boolean;
  isLatestForTransaction: boolean;
  chatOptions?: AssistantChatOptions;
  undoneIds?: Set<string>;
  disabled?: boolean;
  onCorrectMovement?: (input: { transactionId: string; categoryId?: string; accountId?: string }) => void;
  onUndoMovement?: (transactionId: string) => void;
}) {
  const [editingField, setEditingField] = useState<"category" | "account" | null>(null);

  const live = chatOptions?.movementStates?.[card.transactionId];
  const isDeleted = Boolean(undoneIds?.has(card.transactionId) || (live && !live.exists));
  const isSuperseded = !isLatestForTransaction && !isDeleted;
  const kind = live?.exists && isLatestForTransaction ? live.kind : card.kind;
  const amount = live?.exists && isLatestForTransaction ? live.amount : card.amount;
  const currency = live?.exists && isLatestForTransaction ? live.currency : card.currency;
  const accountId = live?.exists && isLatestForTransaction ? live.accountId : card.accountId;
  const accountName = live?.exists && isLatestForTransaction ? live.accountName : card.accountName;
  const categoryId = live?.exists && isLatestForTransaction ? live.categoryId : card.categoryId;
  const categoryName = live?.exists && isLatestForTransaction ? live.categoryName : card.categoryName;
  const dateISO = live?.exists && isLatestForTransaction ? live.dateISO : card.dateISO;
  const note = live?.exists && isLatestForTransaction ? live.note : card.note;
  const canEdit = Boolean(isLatestForTransaction && !isDeleted && (!live || live.canEdit) && onCorrectMovement);

  const validCategories = (chatOptions?.categories ?? []).filter((c) => c.kind === kind);
  const validAccounts = (chatOptions?.accounts ?? []).filter((a) => a.currency_code === currency);

  const isIncome = kind === "income";
  const amountColor = isDeleted
    ? "text-[var(--muted)] line-through"
    : isSuperseded
      ? "text-[var(--muted)]"
      : isIncome
        ? "text-[var(--positive)]"
        : "text-[var(--negative)]";

  if (!isLatestForTransaction || isDeleted) {
    const statusLabel = isDeleted ? "Deshecho" : "Corregido";
    return (
      <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)]/70 px-3 py-2 text-xs text-[var(--muted)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex shrink-0 items-center rounded-full bg-[var(--raised)] px-2 py-0.5 text-[11px] font-semibold text-[var(--muted)]">
              {statusLabel}
            </span>
            <span className="truncate">
              {categoryName ?? "Sin categoría"} · {accountName ?? "Sin cuenta"}
            </span>
          </div>
          <span className={`shrink-0 font-semibold tabular-nums ${amountColor}`}>
            {isIncome ? "+" : "−"}
            {formatAmount(amount, currency)}
          </span>
        </div>
      </div>
    );
  }

  if (compact) {
    return (
      <div className="rounded-xl border border-[var(--line)] bg-[var(--canvas)] p-2.5 text-xs">
        <div className="flex items-baseline justify-between gap-2">
          <span className={`shrink-0 font-semibold tabular-nums text-sm ${amountColor}`}>
            {isIncome ? "+" : "−"}
            {formatAmount(amount, currency)}
          </span>
          <span className="min-w-0 truncate text-[var(--muted)]">
            {note ? note : isIncome ? "Ingreso" : "Gasto"} · {formatShortDate(dateISO)}
          </span>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {canEdit && validCategories.length > 0 ? (
            <button
              type="button"
              disabled={disabled}
              aria-expanded={editingField === "category"}
              aria-label={`Categoría: ${categoryName ?? "Sin categoría"}`}
              onClick={() => setEditingField((prev) => (prev === "category" ? null : "category"))}
              className={`inline-flex min-h-11 items-center rounded-lg border px-2.5 text-xs font-medium transition-colors sm:min-h-9 ${
                editingField === "category"
                  ? "border-[var(--action)] bg-[var(--accent-soft)] text-[var(--action)]"
                  : "border-[var(--line)] bg-[var(--panel)] text-[var(--ink)] hover:border-[var(--action)]"
              }`}
            >
              {categoryName ?? "Sin categoría"}
            </button>
          ) : (
            <span className="inline-flex min-h-8 items-center rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2 text-xs text-[var(--ink)]">
              {categoryName ?? "Sin categoría"}
            </span>
          )}

          {canEdit && validAccounts.length > 0 ? (
            <button
              type="button"
              disabled={disabled}
              aria-expanded={editingField === "account"}
              aria-label={`Cuenta: ${accountName ?? "Sin cuenta"}`}
              onClick={() => setEditingField((prev) => (prev === "account" ? null : "account"))}
              className={`inline-flex min-h-11 items-center rounded-lg border px-2.5 text-xs font-medium transition-colors sm:min-h-9 ${
                editingField === "account"
                  ? "border-[var(--action)] bg-[var(--accent-soft)] text-[var(--action)]"
                  : "border-[var(--line)] bg-[var(--panel)] text-[var(--ink)] hover:border-[var(--action)]"
              }`}
            >
              {accountName ?? "Sin cuenta"}
            </button>
          ) : (
            <span className="inline-flex min-h-8 items-center rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2 text-xs text-[var(--ink)]">
              {accountName ?? "Sin cuenta"}
            </span>
          )}

          {(!live || live.canEdit) && onUndoMovement && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onUndoMovement(card.transactionId)}
              className="ml-auto inline-flex min-h-11 items-center rounded-lg border border-[var(--line)] px-2.5 text-xs font-medium text-[var(--muted)] transition-colors hover:border-[var(--negative)] hover:text-[var(--negative)] sm:min-h-9"
            >
              Deshacer
            </button>
          )}
        </div>

        {editingField === "category" && canEdit && (
          <div
            role="group"
            data-assistant-options="true"
            aria-label="Elegí una categoría"
            className="mt-2 rounded-lg border border-[var(--line)] bg-[var(--panel)] p-2"
          >
            <div className="flex flex-wrap gap-1.5">
              {validCategories.map((cat) => {
                const isCurrent = cat.id === categoryId;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    disabled={disabled || isCurrent}
                    onClick={() => {
                      setEditingField(null);
                      onCorrectMovement?.({ transactionId: card.transactionId, categoryId: cat.id });
                    }}
                    className={`inline-flex min-h-11 items-center rounded-lg border px-2.5 text-xs font-medium transition-colors sm:min-h-9 ${
                      isCurrent
                        ? "border-[var(--action)] bg-[var(--accent-soft)] text-[var(--action)]"
                        : "border-[var(--line)] bg-[var(--canvas)] text-[var(--ink)] hover:border-[var(--action)]"
                    }`}
                  >
                    {cat.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {editingField === "account" && canEdit && (
          <div
            role="group"
            data-assistant-options="true"
            aria-label="Elegí una cuenta"
            className="mt-2 rounded-lg border border-[var(--line)] bg-[var(--panel)] p-2"
          >
            <div className="flex flex-wrap gap-1.5">
              {validAccounts.map((acc) => {
                const isCurrent = acc.id === accountId;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    disabled={disabled || isCurrent}
                    onClick={() => {
                      setEditingField(null);
                      onCorrectMovement?.({ transactionId: card.transactionId, accountId: acc.id });
                    }}
                    className={`inline-flex min-h-11 items-center rounded-lg border px-2.5 text-xs font-medium transition-colors sm:min-h-9 ${
                      isCurrent
                        ? "border-[var(--action)] bg-[var(--accent-soft)] text-[var(--action)]"
                        : "border-[var(--line)] bg-[var(--canvas)] text-[var(--ink)] hover:border-[var(--action)]"
                    }`}
                  >
                    {acc.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-3.5 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              isIncome
                ? "bg-[var(--positive)]/15 text-[var(--positive)]"
                : "bg-[var(--negative)]/15 text-[var(--negative)]"
            }`}
          >
            {isIncome ? "Ingreso" : "Gasto"}
          </span>
          <span className="text-xs text-[var(--muted)]">{formatShortDate(dateISO)}</span>
        </div>
        <span className={`font-semibold tabular-nums text-base ${amountColor}`}>
          {isIncome ? "+" : "−"}
          {formatAmount(amount, currency)}
        </span>
      </div>

      {note && <p className="mt-1.5 text-xs text-[var(--muted)]">«{note}»</p>}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {canEdit && validCategories.length > 0 ? (
          <button
            type="button"
            disabled={disabled}
            aria-expanded={editingField === "category"}
            onClick={() => setEditingField((prev) => (prev === "category" ? null : "category"))}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors ${
              editingField === "category"
                ? "border-[var(--action)] bg-[var(--accent-soft)] text-[var(--action)]"
                : "border-[var(--line)] bg-[var(--canvas)] text-[var(--ink)] hover:border-[var(--action)]"
            }`}
          >
            <span className="text-[var(--muted)]">Categoría:</span>
            <span>{categoryName ?? "Sin categoría"}</span>
          </button>
        ) : (
          <span className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-[var(--line)] bg-[var(--canvas)] px-3 text-xs text-[var(--muted)]">
            <span>Categoría:</span>
            <strong className="font-medium text-[var(--ink)]">{categoryName ?? "Sin categoría"}</strong>
          </span>
        )}

        {canEdit && validAccounts.length > 0 ? (
          <button
            type="button"
            disabled={disabled}
            aria-expanded={editingField === "account"}
            onClick={() => setEditingField((prev) => (prev === "account" ? null : "account"))}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors ${
              editingField === "account"
                ? "border-[var(--action)] bg-[var(--accent-soft)] text-[var(--action)]"
                : "border-[var(--line)] bg-[var(--canvas)] text-[var(--ink)] hover:border-[var(--action)]"
            }`}
          >
            <span className="text-[var(--muted)]">Cuenta:</span>
            <span>{accountName ?? "Sin cuenta"}</span>
          </button>
        ) : (
          <span className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-[var(--line)] bg-[var(--canvas)] px-3 text-xs text-[var(--muted)]">
            <span>Cuenta:</span>
            <strong className="font-medium text-[var(--ink)]">{accountName ?? "Sin cuenta"}</strong>
          </span>
        )}

        {(!live || live.canEdit) && onUndoMovement && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onUndoMovement(card.transactionId)}
            className="ml-auto inline-flex min-h-11 items-center rounded-xl border border-[var(--line)] px-3 text-xs font-medium text-[var(--muted)] transition-colors hover:border-[var(--negative)] hover:text-[var(--negative)]"
          >
            Deshacer
          </button>
        )}
      </div>

      {editingField === "category" && canEdit && (
        <div
          role="group"
            data-assistant-options="true"
          aria-label="Elegí una categoría"
          className="mt-2.5 rounded-xl border border-[var(--line)] bg-[var(--canvas)] p-2.5"
        >
          <p className="mb-2 text-[11px] font-medium text-[var(--muted)]">
            Cambiar categoría ({isIncome ? "ingresos" : "gastos"}):
          </p>
          <div className="flex flex-wrap gap-1.5">
            {validCategories.map((cat) => {
              const isCurrent = cat.id === categoryId;
              return (
                <button
                  key={cat.id}
                  type="button"
                  disabled={disabled || isCurrent}
                  onClick={() => {
                    setEditingField(null);
                    onCorrectMovement?.({ transactionId: card.transactionId, categoryId: cat.id });
                  }}
                  className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-medium transition-colors ${
                    isCurrent
                      ? "border-[var(--action)] bg-[var(--accent-soft)] text-[var(--action)]"
                      : "border-[var(--line)] bg-[var(--panel)] text-[var(--ink)] hover:border-[var(--action)]"
                  }`}
                >
                  {cat.name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {editingField === "account" && canEdit && (
        <div
          role="group"
            data-assistant-options="true"
          aria-label="Elegí una cuenta"
          className="mt-2.5 rounded-xl border border-[var(--line)] bg-[var(--canvas)] p-2.5"
        >
          <p className="mb-2 text-[11px] font-medium text-[var(--muted)]">
            Cambiar cuenta ({currency}):
          </p>
          <div className="flex flex-wrap gap-1.5">
            {validAccounts.map((acc) => {
              const isCurrent = acc.id === accountId;
              return (
                <button
                  key={acc.id}
                  type="button"
                  disabled={disabled || isCurrent}
                  onClick={() => {
                    setEditingField(null);
                    onCorrectMovement?.({ transactionId: card.transactionId, accountId: acc.id });
                  }}
                  className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-medium transition-colors ${
                    isCurrent
                      ? "border-[var(--action)] bg-[var(--accent-soft)] text-[var(--action)]"
                      : "border-[var(--line)] bg-[var(--panel)] text-[var(--ink)] hover:border-[var(--action)]"
                  }`}
                >
                  {acc.name}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function BalancesCardView({ card }: { card: BalancesCard }) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? card.rows : card.rows.slice(0, LIST_PREVIEW_LIMIT);
  return (
    <div className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-3.5 text-sm">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--subtle)]">
        Saldos
      </p>
      <ul className="divide-y divide-[var(--line)]">
        {visible.map((row) => {
          const negative = row.balance.startsWith("-");
          return (
            <li key={row.accountId} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
              <span className="min-w-0 truncate text-[var(--ink)]">
                {row.name}
                <span className="ml-1.5 text-[11px] text-[var(--muted)]">{row.currency}</span>
              </span>
              <span
                className={`shrink-0 font-semibold tabular-nums ${
                  negative ? "text-[var(--negative)]" : "text-[var(--ink)]"
                }`}
              >
                {formatAmount(row.balance, row.currency)}
              </span>
            </li>
          );
        })}
      </ul>
      <ExpandToggle total={card.rows.length} expanded={expanded} onToggle={() => setExpanded((e) => !e)} />
    </div>
  );
}

function AggregateCardView({ card }: { card: AggregateCard }) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? card.rows : card.rows.slice(0, LIST_PREVIEW_LIMIT);
  const isIncome = card.kind === "income";
  const measureTitle: Record<string, string> = {
    suma: isIncome ? "Total de ingresos" : "Total de gastos",
    promedio: isIncome ? "Promedio de ingresos" : "Promedio de gastos",
    cantidad: isIncome ? "Cantidad de ingresos" : "Cantidad de gastos",
    maximo: isIncome ? "Ingreso más alto" : "Gasto más alto",
    minimo: isIncome ? "Ingreso más bajo" : "Gasto más bajo",
  };

  return (
    <div className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-3.5 text-sm">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--subtle)]">
        {measureTitle[card.measure] ?? "Resumen"}
      </p>
      <ul className="divide-y divide-[var(--line)]">
        {visible.map((row, idx) => (
          <li
            key={`${row.currency}-${row.label ?? idx}`}
            className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0"
          >
            <div className="min-w-0">
              <p className="truncate font-medium text-[var(--ink)]">
                {row.label ?? (row.currency === "USD" ? "Dólares (USD)" : "Pesos (ARS)")}
              </p>
              <p className="text-xs text-[var(--muted)]">
                {row.count} {row.count === 1 ? "movimiento" : "movimientos"} · {row.currency}
              </p>
            </div>
            <span
              className={`shrink-0 font-semibold tabular-nums ${
                isIncome ? "text-[var(--positive)]" : "text-[var(--ink)]"
              }`}
            >
              {card.measure === "cantidad"
                ? `${row.count}`
                : formatAmount(row.value, row.currency)}
            </span>
          </li>
        ))}
      </ul>
      <ExpandToggle total={card.rows.length} expanded={expanded} onToggle={() => setExpanded((e) => !e)} />
    </div>
  );
}

function MovementsCardView({ card }: { card: MovementsCard }) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? card.rows : card.rows.slice(0, LIST_PREVIEW_LIMIT);
  return (
    <div className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-3.5 text-sm">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--subtle)]">
        Movimientos ({card.rows.length})
      </p>
      <ul className="divide-y divide-[var(--line)]">
        {visible.map((row) => {
          const isIncome = row.kind === "income";
          const isTransfer = row.kind === "transfer";
          const color = isTransfer
            ? "text-[var(--info)]"
            : isIncome
              ? "text-[var(--positive)]"
              : "text-[var(--negative)]";
          return (
            <li key={row.transactionId} className="flex items-start justify-between gap-3 py-2 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <p className="truncate font-medium text-[var(--ink)]">
                  {row.categoryName ?? (isIncome ? "Ingreso" : isTransfer ? "Traspaso" : "Gasto")}
                  {row.note ? <span className="font-normal text-[var(--muted)]"> · {row.note}</span> : null}
                </p>
                <p className="text-xs text-[var(--muted)]">
                  {formatShortDate(row.dateISO)}
                  {row.accountName ? ` · ${row.accountName}` : ""}
                </p>
              </div>
              <span className={`shrink-0 font-semibold tabular-nums ${color}`}>
                {isIncome ? "+" : isTransfer ? "" : "−"}
                {formatAmount(row.amount, row.currency)}
              </span>
            </li>
          );
        })}
      </ul>
      <ExpandToggle total={card.rows.length} expanded={expanded} onToggle={() => setExpanded((e) => !e)} />
    </div>
  );
}

function CreditCardsCardView({ card }: { card: CreditCardsCard }) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? card.rows : card.rows.slice(0, LIST_PREVIEW_LIMIT);
  return (
    <div className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-3.5 text-sm">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--subtle)]">
        Tarjetas de crédito
      </p>
      <ul className="divide-y divide-[var(--line)]">
        {visible.map((row, idx) => (
          <li key={`${row.name}-${row.currency}-${idx}`} className="py-2.5 first:pt-0 last:pb-0">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-medium text-[var(--ink)]">
                {row.name} <span className="text-xs text-[var(--muted)]">{row.currency}</span>
              </span>
              <span className="font-semibold tabular-nums text-[var(--negative)]">
                {formatAmount(row.used, row.currency)}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-[var(--muted)]">
              {row.available !== null && (
                <span className="tabular-nums">Disponible: {formatAmount(row.available, row.currency)}</span>
              )}
              {row.limit !== null && (
                <span className="tabular-nums">Límite: {formatAmount(row.limit, row.currency)}</span>
              )}
              {row.dueDateISO && <span>Vence: {formatShortDate(row.dueDateISO)}</span>}
            </div>
          </li>
        ))}
      </ul>
      <ExpandToggle total={card.rows.length} expanded={expanded} onToggle={() => setExpanded((e) => !e)} />
    </div>
  );
}

function FixedExpensesCardView({ card }: { card: FixedExpensesCard }) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? card.rows : card.rows.slice(0, LIST_PREVIEW_LIMIT);
  return (
    <div className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-3.5 text-sm">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--subtle)]">
        Vencimientos
      </p>
      <ul className="divide-y divide-[var(--line)]">
        {visible.map((row, idx) => (
          <li key={`${row.name}-${row.dueDateISO}-${idx}`} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
            <div className="min-w-0">
              <p className="truncate font-medium text-[var(--ink)]">{row.name}</p>
              <p className={`text-xs ${row.overdue ? "font-medium text-[var(--negative)]" : "text-[var(--muted)]"}`}>
                {row.overdue ? "Vencido" : `Vence ${formatShortDate(row.dueDateISO)}`}
              </p>
            </div>
            <span className="shrink-0 font-semibold tabular-nums text-[var(--ink)]">
              {formatAmount(row.amount, row.currency)}
            </span>
          </li>
        ))}
      </ul>
      <ExpandToggle total={card.rows.length} expanded={expanded} onToggle={() => setExpanded((e) => !e)} />
    </div>
  );
}

function GoalsCardView({ card }: { card: GoalsCard }) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? card.rows : card.rows.slice(0, LIST_PREVIEW_LIMIT);
  return (
    <div className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-3.5 text-sm">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--subtle)]">
        Objetivos de ahorro
      </p>
      <ul className="space-y-3">
        {visible.map((row, idx) => {
          const reached = row.percent >= 100;
          const barWidth = Math.min(100, Math.max(0, row.percent));
          return (
            <li key={`${row.name}-${row.currency}-${idx}`}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate font-medium text-[var(--ink)]">{row.name}</span>
                <span className={`shrink-0 text-xs font-semibold tabular-nums ${reached ? "text-[var(--positive)]" : "text-[var(--muted)]"}`}>
                  {row.percent.toLocaleString("es-AR")}%
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--raised)]">
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${reached ? "bg-[var(--positive)]" : "bg-[var(--action)]"}`}
                  data-assistant-bar="true"
                  style={{ width: `${barWidth}%` }}
                />
              </div>
              <p className="mt-1 text-xs tabular-nums text-[var(--muted)]">
                {formatAmount(row.saved, row.currency)} de {formatAmount(row.target, row.currency)}
              </p>
            </li>
          );
        })}
      </ul>
      <ExpandToggle total={card.rows.length} expanded={expanded} onToggle={() => setExpanded((e) => !e)} />
    </div>
  );
}

const ACCOUNT_KIND_LABELS: Record<string, string> = {
  cash: "Efectivo",
  bank: "Banco",
  credit: "Crédito",
  investment: "Inversión",
  wallet: "Billetera",
  other: "Otra",
};

/** Same look as the account picker in Patrimonio, for accounts without a known brand. */
const ACCOUNT_KIND_ICONS: Record<string, { icon: string; iconColor: string }> = {
  cash: { icon: "cash", iconColor: "#1baf7a" },
  bank: { icon: "bank", iconColor: "#3987e5" },
  credit: { icon: "credit-card", iconColor: "#d55181" },
  investment: { icon: "trending-up", iconColor: "#1baf7a" },
  wallet: { icon: "wallet", iconColor: "#3987e5" },
  other: { icon: "other", iconColor: "#3987e5" },
};

function AccountChoiceView({
  card,
  disabled,
  onChoose,
  onCancel,
}: {
  card: AccountChoiceCard;
  disabled?: boolean;
  onChoose: (choice: { accountId: string; name: string; currency: string }) => void;
  onCancel?: () => void;
}) {
  return (
    <div role="group" aria-label="Elegí una cuenta" data-assistant-choice="true">
      <ul className="grid grid-cols-2 gap-2">
        {card.rows.map((row) => (
          <li key={row.accountId} className="flex min-w-0">
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChoose(row)}
              className="flex min-h-14 w-full min-w-0 items-center gap-2.5 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-2.5 text-left transition-colors hover:border-[var(--action)] hover:bg-[var(--raised)] disabled:opacity-50"
            >
              <PaymentLogo
                name={row.name}
                size={28}
                className=""
                {...(row.icon && row.iconColor
                  ? { icon: row.icon, iconColor: row.iconColor }
                  : paymentProvider(row.name)
                    ? {}
                    : ACCOUNT_KIND_ICONS[row.kind] ?? ACCOUNT_KIND_ICONS.other)}
              />
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-medium leading-tight break-words text-[var(--ink)]">{row.name}</span>
                <span className="mt-0.5 block text-[11px] leading-tight text-[var(--muted)]">
                  {ACCOUNT_KIND_LABELS[row.kind] ?? "Cuenta"} · {row.currency}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {onCancel && (
        <button
          type="button"
          disabled={disabled}
          onClick={onCancel}
          className="mt-1 inline-flex min-h-11 items-center rounded-lg px-2 text-xs font-medium text-[var(--muted)] underline hover:text-[var(--ink)]"
        >
          Cancelar
        </button>
      )}
    </div>
  );
}

export function AssistantCards({
  cards,
  messageId,
  compact = false,
  latestMovementCardMsgId,
  chatOptions,
  undoneIds,
  disabled,
  onCorrectMovement,
  onUndoMovement,
  choiceMessageId,
  onChooseAccount,
  onCancelChoice,
}: AssistantCardsProps) {
  // Once answered, the options are only noise in the conversation.
  const visible = cards.filter((card) => card.type !== "account_choice" || (choiceMessageId === messageId && onChooseAccount));
  if (!visible.length) return null;

  return (
    <div data-assistant-cards="true" className={compact ? "mt-1.5 flex flex-col gap-2" : "mt-2.5 flex flex-col gap-2.5"}>
      {visible.map((card, index) => {
        switch (card.type) {
          case "movement": {
            const latestId = latestMovementCardMsgId?.get(card.transactionId);
            const isLatestForTransaction = !latestId || latestId === messageId;
            return (
              <MovementCardView
                key={`movement-${card.transactionId}-${index}`}
                card={card}
                compact={compact}
                isLatestForTransaction={isLatestForTransaction}
                chatOptions={chatOptions}
                undoneIds={undoneIds}
                disabled={disabled}
                onCorrectMovement={onCorrectMovement}
                onUndoMovement={onUndoMovement}
              />
            );
          }
          case "balances":
            return <BalancesCardView key={`balances-${index}`} card={card} />;
          case "aggregate":
            return <AggregateCardView key={`aggregate-${index}`} card={card} />;
          case "movements":
            return <MovementsCardView key={`movements-${index}`} card={card} />;
          case "credit_cards":
            return <CreditCardsCardView key={`credit-cards-${index}`} card={card} />;
          case "fixed_expenses":
            return <FixedExpensesCardView key={`fixed-expenses-${index}`} card={card} />;
          case "goals":
            return <GoalsCardView key={`goals-${index}`} card={card} />;
          case "account_choice":
            return (
              <AccountChoiceView
                key={`account-choice-${index}`}
                card={card}
                disabled={disabled}
                onChoose={onChooseAccount!}
                onCancel={onCancelChoice}
              />
            );
        }
      })}
    </div>
  );
}
