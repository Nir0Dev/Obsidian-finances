import { createHash, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { listOwnAccounts } from "../accounts/accounts.ts";
import {
  deleteOwnTransaction,
  transactionErrorMessage,
} from "../movements/transactions/transactions.ts";
import { dashboardMonth } from "../overview/dashboard-month.ts";
import { hasCurrentAssistantConsent } from "./consent.ts";
import {
  correctAssistantMovement,
  type CorrectMovementInput,
  type CorrectMovementResult,
} from "./correct-movement.ts";
import { OpenRouterError, openRouterErrorMessage } from "./openrouter.ts";
import { formatTransactionDeletedReply } from "./replies.ts";
import { isWithin24Hours } from "./resolve.ts";
import {
  MAX_BILLED_AUDIO_SECONDS,
  transcribeAudio,
  validateAudio,
} from "./transcription.ts";

export const AUDIO_RESERVE_USD = 0.005;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCK_STALE_SECONDS = 90;

export type AssistantActionDeps = {
  userId: string | null;
  now: Date;
  enabled: boolean;
  participant: {
    consented_at: string | null;
    consent_version: string | null;
    monthly_budget_usd: string;
  } | null;
  client: SupabaseClient;
  service: SupabaseClient;
  apiKey: string;
  fetchImpl?: typeof fetch;
};

/**
 * Deterministic RFC 4122-shaped UUID derived from (userId, scope) using SHA-256.
 * Used as request_id in assistant_claim_request to serialize per-user audio and per-movement mutations.
 */
export function lockId(userId: string, scope: string): string {
  const hex = createHash("sha256").update(`${userId}:${scope}`).digest("hex");
  const variant = ((parseInt(hex.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(18, 20)}-${hex.slice(20, 32)}`;
}

function authorizeAction(
  deps: AssistantActionDeps,
): { ok: true; userId: string; budgetUsd: number } | { ok: false; error: string } {
  if (!deps.userId) {
    return { ok: false, error: "Iniciá sesión para usar el asistente." };
  }
  if (!deps.enabled) {
    return { ok: false, error: "El asistente no está habilitado." };
  }
  if (!deps.participant) {
    return { ok: false, error: "Tu cuenta no está habilitada para el piloto." };
  }
  if (!hasCurrentAssistantConsent(deps.participant)) {
    return { ok: false, error: "Aceptá el consentimiento vigente antes de usar el asistente." };
  }
  return {
    ok: true,
    userId: deps.userId,
    budgetUsd: Number(deps.participant.monthly_budget_usd) || 1.0,
  };
}

async function acquireLock(
  service: SupabaseClient,
  userId: string,
  requestId: string,
): Promise<{ acquired: true; updatedAt: string } | { acquired: false; busy: boolean }> {
  try {
    const { data, error } = await service.rpc("assistant_claim_request", {
      p_user_id: userId,
      p_request_id: requestId,
      p_stale_seconds: LOCK_STALE_SECONDS,
    });
    if (error) return { acquired: false, busy: false };
    const row = Array.isArray(data) ? data[0] : data;
    if (!row || !row.claimed) return { acquired: false, busy: true };

    // Read the exact raw updated_at string from DB (without Date conversion to preserve microseconds).
    const { data: lockRow, error: readErr } = await service
      .from("assistant_requests")
      .select("updated_at")
      .eq("user_id", userId)
      .eq("request_id", requestId)
      .maybeSingle();

    const updatedAt =
      !readErr && typeof lockRow?.updated_at === "string" && lockRow.updated_at.length > 0
        ? lockRow.updated_at
        : null;

    if (!updatedAt) {
      return { acquired: false, busy: false };
    }
    return { acquired: true, updatedAt };
  } catch {
    return { acquired: false, busy: false };
  }
}

async function releaseLock(
  service: SupabaseClient,
  userId: string,
  requestId: string,
  updatedAt: string,
): Promise<void> {
  try {
    await service
      .from("assistant_requests")
      .delete()
      .eq("user_id", userId)
      .eq("request_id", requestId)
      .eq("updated_at", updatedAt);
  } catch {
    // Best-effort release; never throws and never touches another owner's row.
  }
}

export async function runTranscribeAudio(
  deps: AssistantActionDeps,
  input: { bytes: Uint8Array; mime: string },
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const access = authorizeAction(deps);
  if (!access.ok) return access;

  const validation = validateAudio(input);
  if (!validation.ok) return validation;

  const audioLockId = lockId(access.userId, "transcribe");
  const lock = await acquireLock(deps.service, access.userId, audioLockId);
  if (!lock.acquired) {
    return {
      ok: false,
      error: lock.busy
        ? "Ya hay una transcripción de audio en curso. Esperá un instante."
        : "No pudimos iniciar la transcripción. Intentá nuevamente.",
    };
  }

  const month = dashboardMonth(undefined, deps.now).value;
  const reservationId = randomUUID();
  let budgetReserved = false;
  let actualCostUsd = 0;

  try {
    try {
      const { data: reserved, error: reserveErr } = await deps.service.rpc("assistant_reserve_budget", {
        p_user_id: access.userId,
        p_month: month,
        p_reserve_usd: AUDIO_RESERVE_USD,
        p_limit_usd: access.budgetUsd,
        p_reservation_id: reservationId,
      });

      if (reserveErr) {
        return { ok: false, error: "No pudimos verificar tu cupo mensual. Intentá nuevamente." };
      }
      if (!reserved) {
        return {
          ok: false,
          error: `Alcanzaste tu cupo mensual del asistente (USD ${access.budgetUsd.toFixed(2)}).`,
        };
      }
      budgetReserved = true;

      try {
        const result = await transcribeAudio(
          { apiKey: deps.apiKey, fetchImpl: deps.fetchImpl },
          { bytes: input.bytes, format: validation.format },
        );
        actualCostUsd = result.costUsd !== null ? result.costUsd : AUDIO_RESERVE_USD;

        if (result.seconds === null) {
          return {
            ok: false,
            error: "No pudimos verificar la duración del audio. Probá grabar nuevamente.",
          };
        }
        if (result.seconds > MAX_BILLED_AUDIO_SECONDS) {
          return {
            ok: false,
            error: "El audio superó la duración máxima permitida (60 segundos). Grabá un mensaje más corto.",
          };
        }
        if (!result.text) {
          return { ok: false, error: "No se escuchó voz clara en el audio. Probá de nuevo." };
        }
        return { ok: true, text: result.text };
      } catch (error) {
        actualCostUsd = error instanceof OpenRouterError && error.code === "timeout" ? AUDIO_RESERVE_USD : 0;
        return { ok: false, error: openRouterErrorMessage(error) };
      }
    } finally {
      await releaseLock(deps.service, access.userId, audioLockId, lock.updatedAt);
    }
  } finally {
    // Always settle budget AFTER releasing the audio lock, even if lock release failed.
    if (budgetReserved) {
      try {
        await deps.service.rpc("assistant_settle_budget", {
          p_user_id: access.userId,
          p_month: month,
          p_reserved_usd: AUDIO_RESERVE_USD,
          p_actual_cost_usd: actualCostUsd,
          p_prompt_tokens: 0,
          p_completion_tokens: 0,
          p_total_tokens: 0,
          p_reservation_id: reservationId,
        });
      } catch {
        // Never mask the transcription result if budget settlement fails transiently.
      }
    }
  }
}

export async function runCorrectMovement(
  deps: AssistantActionDeps,
  input: CorrectMovementInput,
): Promise<(Extract<CorrectMovementResult, { ok: true }> & { messageSaved: boolean }) | { ok: false; error: string }> {
  const access = authorizeAction(deps);
  if (!access.ok) return access;

  const txId = typeof input?.transactionId === "string" ? input.transactionId.trim() : "";
  if (!UUID_RE.test(txId)) {
    return { ok: false, error: "Identificador de movimiento inválido." };
  }

  const moveLockId = lockId(access.userId, `movement:${txId}`);
  const lock = await acquireLock(deps.service, access.userId, moveLockId);
  if (!lock.acquired) {
    return {
      ok: false,
      error: lock.busy
        ? "Ese movimiento se está modificando en este momento. Esperá un instante."
        : "No pudimos procesar la corrección. Intentá nuevamente.",
    };
  }

  try {
    const result = await correctAssistantMovement(
      { client: deps.client, userId: access.userId, now: deps.now },
      input,
    );
    if (!result.ok) return result;

    if (result.unchanged) {
      return { ...result, messageSaved: false };
    }

    const expiresAt = new Date(deps.now.getTime() + 24 * 60 * 60 * 1000).toISOString();
    let messageSaved = true;
    try {
      const { error: insertErr } = await deps.service.from("assistant_messages").insert({
        user_id: access.userId,
        role: "assistant",
        content: result.reply,
        metadata: {
          toolCalled: "corregir_movimiento",
          updatedTransactionId: result.card.transactionId,
          cards: [result.card],
        },
        expires_at: expiresAt,
      });
      if (insertErr) messageSaved = false;
    } catch {
      messageSaved = false;
    }

    return { ...result, messageSaved };
  } finally {
    await releaseLock(deps.service, access.userId, moveLockId, lock.updatedAt);
  }
}

export async function runUndoMovement(
  deps: AssistantActionDeps,
  transactionId: string,
): Promise<{ ok: true; reply: string; messageSaved: boolean } | { ok: false; error: string }> {
  const access = authorizeAction(deps);
  if (!access.ok) return access;

  const txId = typeof transactionId === "string" ? transactionId.trim() : "";
  if (!UUID_RE.test(txId)) {
    return { ok: false, error: "Identificador de movimiento inválido." };
  }

  const moveLockId = lockId(access.userId, `movement:${txId}`);
  const lock = await acquireLock(deps.service, access.userId, moveLockId);
  if (!lock.acquired) {
    return {
      ok: false,
      error: lock.busy
        ? "Ese movimiento se está modificando en este momento. Esperá un instante."
        : "No pudimos deshacer el movimiento. Intentá nuevamente.",
    };
  }

  try {
    const { data: op } = await deps.client
      .from("assistant_operations")
      .select("request_id,transaction_id,created_at")
      .eq("user_id", access.userId)
      .eq("transaction_id", txId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!op) {
      return {
        ok: false,
        error: "Solo podés deshacer movimientos creados por el asistente en las últimas 24 horas.",
      };
    }
    if (!isWithin24Hours(String(op.created_at), deps.now)) {
      return {
        ok: false,
        error: "Pasaron más de 24 horas. Eliminá este movimiento desde Movimientos.",
      };
    }

    const [txRes, accounts] = await Promise.all([
      deps.client
        .from("transactions")
        .select("id,kind,amount::text,currency_code,account_id,note")
        .eq("user_id", access.userId)
        .eq("id", txId)
        .maybeSingle(),
      listOwnAccounts(deps.client, access.userId),
    ]);

    const tx = txRes.data as {
      id: string;
      kind: string;
      amount: string;
      currency_code: string;
      account_id: string | null;
      note: string | null;
    } | null;

    try {
      await deleteOwnTransaction(deps.client, access.userId, txId);
    } catch (error) {
      return { ok: false, error: transactionErrorMessage(error) };
    }

    const accountName = tx?.account_id ? (accounts.find((a) => a.id === tx.account_id)?.name ?? null) : null;
    const undoReply = formatTransactionDeletedReply(
      tx
        ? {
            kind: tx.kind,
            amount: tx.amount,
            currency: tx.currency_code,
            accountName,
            note: tx.note,
          }
        : undefined,
    );

    const expiresAt = new Date(deps.now.getTime() + 24 * 60 * 60 * 1000).toISOString();
    let messageSaved = true;
    try {
      const { error: insertMsgErr } = await deps.service.from("assistant_messages").insert({
        user_id: access.userId,
        role: "assistant",
        content: undoReply,
        metadata: { deletedTransactionId: txId, toolCalled: "deshacer_movimiento" },
        expires_at: expiresAt,
      });
      if (insertMsgErr) messageSaved = false;
    } catch {
      messageSaved = false;
    }

    return { ok: true, reply: undoReply, messageSaved };
  } finally {
    await releaseLock(deps.service, access.userId, moveLockId, lock.updatedAt);
  }
}
