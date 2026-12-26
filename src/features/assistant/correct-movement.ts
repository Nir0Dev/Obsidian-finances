import type { SupabaseClient } from "@supabase/supabase-js";
import { listOwnAccounts } from "../accounts/accounts.ts";
import { listOwnCategories } from "../categories/categories.ts";
import {
  transactionErrorMessage,
  updateOwnTransaction,
} from "../movements/transactions/transactions.ts";
import { toCardDecimal, type MovementCard } from "./cards.ts";
import { formatTransactionUpdatedReply } from "./replies.ts";
import { isWithin24Hours } from "./resolve.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CorrectMovementInput = {
  transactionId: string;
  categoryId?: string;
  accountId?: string;
};

export type CorrectMovementResult =
  | { ok: true; card: MovementCard; reply: string; unchanged?: boolean }
  | { ok: false; error: string };

function formatBuenosAiresDay(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
}

export async function correctAssistantMovement(
  deps: { client: SupabaseClient; userId: string; now: Date },
  input: CorrectMovementInput,
): Promise<CorrectMovementResult> {
  const transactionId = typeof input?.transactionId === "string" ? input.transactionId.trim() : "";
  const categoryId = typeof input?.categoryId === "string" && input.categoryId.trim() ? input.categoryId.trim() : undefined;
  const accountId = typeof input?.accountId === "string" && input.accountId.trim() ? input.accountId.trim() : undefined;

  if (!UUID_RE.test(transactionId)) {
    return { ok: false, error: "Identificador de movimiento inválido." };
  }

  const hasCategory = categoryId !== undefined;
  const hasAccount = accountId !== undefined;
  if (hasCategory === hasAccount) {
    return { ok: false, error: "Indicá exactamente una categoría o una cuenta para corregir." };
  }
  if (hasCategory && !UUID_RE.test(categoryId)) {
    return { ok: false, error: "Identificador de categoría inválido." };
  }
  if (hasAccount && !UUID_RE.test(accountId)) {
    return { ok: false, error: "Identificador de cuenta inválido." };
  }

  const { data: op, error: opErr } = await deps.client
    .from("assistant_operations")
    .select("request_id,transaction_id,created_at")
    .eq("user_id", deps.userId)
    .eq("transaction_id", transactionId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (opErr || !op) {
    return { ok: false, error: "Solo podés corregir movimientos creados por el asistente en las últimas 24 horas." };
  }
  if (!isWithin24Hours(String(op.created_at), deps.now)) {
    return { ok: false, error: "Pasaron más de 24 horas desde que se registró ese movimiento. Corregilo desde Movimientos." };
  }

  const { data: existing, error: fetchErr } = await deps.client
    .from("transactions")
    .select("id,kind,amount::text,currency_code,account_id,category_id,note,occurred_at")
    .eq("user_id", deps.userId)
    .eq("id", transactionId)
    .maybeSingle();

  if (fetchErr || !existing) {
    return { ok: false, error: "No encontramos ese movimiento para corregir." };
  }

  const tx = existing as {
    id: string;
    kind: string;
    amount: string;
    currency_code: string;
    account_id: string | null;
    category_id: string | null;
    note: string | null;
    occurred_at: string;
  };

  if (tx.kind !== "expense" && tx.kind !== "income") {
    return { ok: false, error: "Solo se pueden corregir gastos o ingresos." };
  }
  if (tx.currency_code !== "ARS" && tx.currency_code !== "USD") {
    return { ok: false, error: "Moneda de movimiento no soportada." };
  }

  const [accounts, categories] = await Promise.all([
    listOwnAccounts(deps.client, deps.userId),
    listOwnCategories(deps.client, deps.userId),
  ]);

  let nextAccount = accounts.find((a) => a.id === tx.account_id);
  let nextCategory = categories.find((c) => c.id === tx.category_id);

  if (hasCategory) {
    const target = categories.find((c) => c.id === categoryId && c.kind === tx.kind);
    if (!target) {
      return { ok: false, error: "Elegí una categoría propia del mismo tipo de movimiento." };
    }
    nextCategory = target;
  }

  if (hasAccount) {
    const target = accounts.find((a) => a.id === accountId);
    if (!target) {
      return { ok: false, error: "Elegí una cuenta propia válida." };
    }
    if (target.currency_code !== tx.currency_code) {
      return {
        ok: false,
        error: `No podés pasar un movimiento en ${tx.currency_code} a ${target.name} (${target.currency_code}).`,
      };
    }
    nextAccount = target;
  }

  if (!nextAccount) {
    return { ok: false, error: "No encontramos la cuenta asociada al movimiento." };
  }
  if (!nextCategory) {
    return { ok: false, error: "No encontramos la categoría asociada al movimiento." };
  }

  const amountDecimal = toCardDecimal(tx.amount);
  const dateISO = formatBuenosAiresDay(tx.occurred_at);

  const unchanged =
    (hasCategory && nextCategory.id === tx.category_id) ||
    (hasAccount && nextAccount.id === tx.account_id);

  if (!unchanged) {
    try {
      await updateOwnTransaction(deps.client, deps.userId, tx.id, {
        kind: tx.kind,
        amount: amountDecimal,
        account_id: nextAccount.id,
        category_id: nextCategory.id,
        note: tx.note,
        occurred_at: tx.occurred_at,
        currency_code: tx.currency_code,
      });
    } catch (error) {
      return { ok: false, error: transactionErrorMessage(error) };
    }
  }

  const card: MovementCard = {
    type: "movement",
    transactionId: tx.id,
    kind: tx.kind,
    amount: amountDecimal,
    currency: tx.currency_code,
    accountId: nextAccount.id,
    accountName: nextAccount.name,
    categoryId: nextCategory.id,
    categoryName: nextCategory.name,
    dateISO,
    note: tx.note,
  };

  const reply = formatTransactionUpdatedReply({
    now: deps.now,
    kind: tx.kind,
    amount: amountDecimal,
    currency: tx.currency_code,
    accountName: nextAccount.name,
    categoryName: nextCategory.name,
    dateISO,
    note: tx.note,
  });

  return { ok: true, card, reply, ...(unchanged ? { unchanged: true } : {}) };
}
