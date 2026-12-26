"use server";

import { randomUUID } from "node:crypto";
import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getDollarType, getQuote } from "@/features/exchange/exchange-server";
import { dashboardMonth } from "@/features/overview/dashboard-month";
import { recordAssistantLegalAudit } from "@/features/legal/server";
import { runCorrectMovement, runTranscribeAudio, runUndoMovement } from "./action-core";
import type { CorrectMovementInput } from "./correct-movement";
import { syncUserEmbeddings } from "./embeddings";
import { procesarMensaje } from "./engine";
import {
  forgetAllAssistantMemories,
  forgetAssistantMemory,
  forgetConceptMemories,
  type AssistantMemorySummary,
} from "./memories";
import { createOpenRouterClient } from "./openrouter";
import { claimPendingActionRequest } from "./pending-claim";
import { foldText } from "./resolve";
import {
  BUDGET_RESERVE_PER_MESSAGE_USD,
  CURRENT_CONSENT_VERSION,
  getAssistantChatOptions,
  getAssistantMemorySummary,
  getAssistantParticipant,
  hasCurrentAssistantConsent,
  getAssistantServiceClient,
  getAssistantUsageSummary,
  isAssistantEnabled,
  listRecentAssistantMessages,
  type AssistantChatOptions,
  type AssistantUsageSummary,
  type StoredAssistantMessage,
} from "./server";
import type { PendingAssistantAction } from "./tools";
import { MAX_AUDIO_BYTES } from "./transcription";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const YES_WORDS = new Set([
  "si",
  "dale",
  "ok",
  "okay",
  "confirmo",
  "confirmar",
  "de una",
  "si por favor",
  "claro",
  "adelante",
  "incluir todos",
  "inclui todos",
  "todos",
  "recordalo",
  "si recordalo",
  "si, recordalo",
]);

function revalidateFinancialAndAssistantPages() {
  revalidatePath("/dashboard/transactions");
  revalidatePath("/dashboard/accounts");
  revalidatePath("/dashboard");
  revalidatePath("/dashboard", "layout");
  revalidatePath("/dashboard/assistant");
  revalidatePath("/dashboard/settings");
}

export type AssistantActionResult = {
  ok: boolean;
  error?: string;
  messages?: StoredAssistantMessage[];
  usage?: AssistantUsageSummary;
  memories?: AssistantMemorySummary;
  chatOptions?: AssistantChatOptions;
};

export type AssistantSessionLoadResult =
  | {
      ok: true;
      consented: boolean;
      messages: StoredAssistantMessage[];
      usage: AssistantUsageSummary;
      chatOptions: AssistantChatOptions;
    }
  | { ok: false; error: string };

export async function loadAssistantSessionAction(): Promise<AssistantSessionLoadResult> {
  const { userId } = await auth.protect();
  if (!isAssistantEnabled()) return { ok: false, error: "El asistente no está habilitado." };
  const participant = await getAssistantParticipant(userId);
  if (!participant) return { ok: false, error: "Tu cuenta no está habilitada para el piloto." };

  const budgetUsd = Number(participant.monthly_budget_usd) || 1.0;
  const now = new Date();
  const consented = hasCurrentAssistantConsent(participant);
  if (!consented) {
    const usage = await getAssistantUsageSummary(userId, budgetUsd, now);
    return {
      ok: true,
      consented: false,
      messages: [],
      usage,
      chatOptions: { accounts: [], categories: [], movementStates: {} },
    };
  }

  const [messages, usage] = await Promise.all([
    listRecentAssistantMessages(userId),
    getAssistantUsageSummary(userId, budgetUsd, now),
  ]);
  const chatOptions = await getAssistantChatOptions(userId, messages, now);
  return {
    ok: true,
    consented: true,
    messages,
    usage,
    chatOptions,
  };
}

function getAiClient() {
  const apiKey = (process.env.OPENROUTER_API_KEY ?? "").trim();
  return createOpenRouterClient({ apiKey });
}

export async function acceptAssistantConsentAction(): Promise<{ ok: boolean; error?: string }> {
  const { userId } = await auth.protect();
  if (!isAssistantEnabled()) return { ok: false, error: "El asistente no está habilitado." };
  const participant = await getAssistantParticipant(userId);
  if (!participant) return { ok: false, error: "Tu cuenta no está habilitada para el piloto." };

  const service = getAssistantServiceClient();
  const { error } = await service
    .from("assistant_participants")
    .update({
      consented_at: new Date().toISOString(),
      consent_version: CURRENT_CONSENT_VERSION,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId);

  if (error) return { ok: false, error: "No pudimos guardar tu consentimiento. Intentá nuevamente." };

  const legalAudit = await recordAssistantLegalAudit(service, userId, CURRENT_CONSENT_VERSION, "accept");
  if (!legalAudit.ok) {
    return { ok: false, error: "No pudimos registrar la constancia de consentimiento. Intentá nuevamente." };
  }

  // First indexing happens after explicit consent AND records its embedding cost in assistant_usage!
  const now = new Date();
  const month = dashboardMonth(undefined, now).value;
  const budgetUsd = Number(participant.monthly_budget_usd) || 1.0;
  const indexResId = randomUUID();
  const indexReserveUsd = 0.005;
  try {
    const { data: reserved } = await service.rpc("assistant_reserve_budget", {
      p_user_id: userId,
      p_month: month,
      p_reserve_usd: indexReserveUsd,
      p_limit_usd: budgetUsd,
      p_reservation_id: indexResId,
    });
    if (reserved) {
      let tokensUsed = 0;
      let costUsd = 0;
      try {
        const client = createServerSupabaseClient();
        const synced = await syncUserEmbeddings({ client, userId, aiClient: getAiClient() });
        tokensUsed = synced.tokensUsed;
        costUsd = synced.costUsd;
      } finally {
        try {
          await service.rpc("assistant_settle_budget", {
            p_user_id: userId,
            p_month: month,
            p_reserved_usd: indexReserveUsd,
            p_actual_cost_usd: costUsd,
            p_prompt_tokens: tokensUsed,
            p_completion_tokens: 0,
            p_total_tokens: tokensUsed,
            p_reservation_id: indexResId,
          });
        } catch {
          // Best-effort settlement on consent indexing.
        }
      }
    }
  } catch {
    // Embeddings will sync lazily on first semantic search.
  }

  revalidatePath("/dashboard/assistant");
  revalidatePath("/dashboard/settings");
  return { ok: true };
}

export async function revokeAssistantConsentAction(): Promise<{ ok: boolean; error?: string }> {
  const { userId } = await auth.protect();
  if (!isAssistantEnabled()) return { ok: false, error: "El asistente no está habilitado." };
  const participant = await getAssistantParticipant(userId);
  if (!participant) return { ok: false, error: "Tu cuenta no está habilitada para el piloto." };

  // Use service client so ALL messages (including expired >24h rows hidden by SELECT RLS) and embeddings are deleted,
  // and check every error explicitly.
  const service = getAssistantServiceClient();

  const [msgRes, embRes, memRes, reqRes, partRes] = await Promise.all([
    service.from("assistant_messages").delete().eq("user_id", userId),
    service.from("assistant_embeddings").delete().eq("user_id", userId),
    service.from("assistant_memories").delete().eq("user_id", userId),
    service.from("assistant_requests").delete().eq("user_id", userId),
    service
      .from("assistant_participants")
      .update({ consented_at: null, consent_version: null, updated_at: new Date().toISOString() })
      .eq("user_id", userId),
  ]);

  if (msgRes.error || embRes.error || memRes.error || reqRes.error || partRes.error) {
    return {
      ok: false,
      error: "No pudimos completar el borrado de tus datos del asistente. Intentá nuevamente.",
    };
  }

  const legalAudit = await recordAssistantLegalAudit(service, userId, CURRENT_CONSENT_VERSION, "revoke");
  if (!legalAudit.ok) {
    return {
      ok: false,
      error: "Se borraron los datos del asistente, pero no pudimos registrar la revocación legal. Intentá nuevamente.",
    };
  }

  revalidatePath("/dashboard/assistant");
  revalidatePath("/dashboard/settings");
  return { ok: true };
}

export async function sendAssistantMessageAction(
  rawText: string,
  clientRequestId?: string,
  selectedAccountId?: string,
): Promise<AssistantActionResult> {
  const { userId } = await auth.protect();
  if (!isAssistantEnabled()) return { ok: false, error: "El asistente no está habilitado." };

  const participant = await getAssistantParticipant(userId);
  if (!participant) return { ok: false, error: "Tu cuenta no está habilitada para el piloto." };
  if (!hasCurrentAssistantConsent(participant)) return { ok: false, error: "Aceptá el consentimiento vigente antes de usar el asistente." };

  const text = typeof rawText === "string" ? rawText.trim() : "";
  if (!text) return { ok: false, error: "Escribí un mensaje." };
  if (text.length > 1000) return { ok: false, error: "El mensaje puede tener hasta 1000 caracteres." };

  const requestId = typeof clientRequestId === "string" ? clientRequestId.trim() : "";
  if (!UUID_REGEX.test(requestId)) {
    return { ok: false, error: "Identificador de envío inválido. Recargá la página e intentá nuevamente." };
  }

  const now = new Date();
  const month = dashboardMonth(undefined, now).value;
  const budgetUsd = Number(participant.monthly_budget_usd) || 1.0;
  const service = getAssistantServiceClient();
  const client = createServerSupabaseClient();

  // Item 6: Claim clientRequestId atomically so retries or double-clicks never re-execute or duplicate.
  const { data: claimRows, error: claimErr } = await service.rpc("assistant_claim_request", {
    p_user_id: userId,
    p_request_id: requestId,
  });
  if (claimErr) {
    return { ok: false, error: "No pudimos registrar el envío. Intentá nuevamente." };
  }
  const claim = Array.isArray(claimRows) ? claimRows[0] : claimRows;
  if (claim && !claim.claimed) {
    if (claim.status === "completed") {
      const [messages, usage] = await Promise.all([
        listRecentAssistantMessages(userId),
        getAssistantUsageSummary(userId, budgetUsd, now),
      ]);
      const chatOptions = await getAssistantChatOptions(userId, messages, now);
      return { ok: true, messages, usage, chatOptions };
    }
    return { ok: false, error: "Ese mensaje ya se está procesando. Esperá un instante." };
  }

  const recentMessages = await listRecentAssistantMessages(userId);
  const lastAssistant = [...recentMessages].reverse().find((m) => m.role === "assistant");
  const pendingAction = (lastAssistant?.metadata?.pendingAction ?? null) as PendingAssistantAction | null;

  let claimedActionId: string | null = null;
  const releaseClaims = async () => {
    const ids = claimedActionId ? [requestId, claimedActionId] : [requestId];
    await service.from("assistant_requests").delete().eq("user_id", userId).in("request_id", ids);
  };

  // Item 6: Guard against concurrent confirmations of the SAME pendingAction (even with different client requestIds).
  if (pendingAction?.actionId && UUID_REGEX.test(pendingAction.actionId) && YES_WORDS.has(foldText(text).replace(/[.!?,]+$/g, ""))) {
    const actionClaim = await claimPendingActionRequest(service, userId, pendingAction.actionId);
    if (actionClaim.status === "error") {
      await releaseClaims();
      return { ok: false, error: actionClaim.error };
    }
    if (actionClaim.status === "already_handled") {
      await service
        .from("assistant_requests")
        .update({ status: "completed", updated_at: new Date().toISOString() })
        .eq("user_id", userId)
        .eq("request_id", requestId);
      const [messages, usage] = await Promise.all([
        listRecentAssistantMessages(userId),
        getAssistantUsageSummary(userId, budgetUsd, now),
      ]);
      const chatOptions = await getAssistantChatOptions(userId, messages, now);
      return { ok: true, messages, usage, chatOptions };
    }
    claimedActionId = pendingAction.actionId;
  }

  // Atomically reserve budget BEFORE calling the model (with reservation_id for stale-reservation recovery).
  const { data: reserved, error: reserveErr } = await service.rpc("assistant_reserve_budget", {
    p_user_id: userId,
    p_month: month,
    p_reserve_usd: BUDGET_RESERVE_PER_MESSAGE_USD,
    p_limit_usd: budgetUsd,
    p_reservation_id: requestId,
  });

  if (reserveErr) {
    await releaseClaims();
    return { ok: false, error: "No pudimos verificar tu cupo mensual. Intentá nuevamente." };
  }

  if (!reserved) {
    await releaseClaims();
    const usage = await getAssistantUsageSummary(userId, budgetUsd, now);
    return {
      ok: false,
      error: `Alcanzaste tu cupo mensual del asistente (USD ${budgetUsd.toFixed(2)}). Se renueva el ${usage.resetDateLabel}.`,
      usage,
    };
  }

  let response;
  try {
    response = await procesarMensaje(
      {
        client,
        userId,
        requestId,
        now,
        history: recentMessages.slice(-6).map((m) => ({
          role: m.role,
          // The confirmation lists every matching note; the model only needs its first line.
          content: m.metadata?.pendingAction?.type === "confirm_concept_aggregate" ? m.content.split("\n")[0] : m.content,
        })),
        pendingAction,
        selectedAccountId: typeof selectedAccountId === "string" ? selectedAccountId : null,
        lastToolCalled: lastAssistant?.metadata?.toolCalled ?? null,
        aiClient: getAiClient(),
        resolveQuote: () => getDollarType(client, userId).then(getQuote).catch(() => null),
        recordOperation: async (transactionId) => {
          const { error: opErr } = await service.from("assistant_operations").upsert(
            {
              request_id: requestId,
              user_id: userId,
              transaction_id: transactionId,
              operation: "create",
            },
            { onConflict: "request_id" },
          );
          if (opErr) throw opErr;
        },
        findOperation: async (transactionId) => {
          let query = client
            .from("assistant_operations")
            .select("request_id,transaction_id,created_at")
            .eq("user_id", userId)
            .not("transaction_id", "is", null)
            .order("created_at", { ascending: false })
            .limit(1);
          if (transactionId) {
            query = query.eq("transaction_id", transactionId);
          }
          const { data } = await query.maybeSingle();
          return data ? (data as { request_id: string; transaction_id: string; created_at: string }) : null;
        },
      },
      text,
    );
  } catch {
    await releaseClaims();
    return { ok: false, error: "No pudimos procesar tu mensaje en este momento. Podés reintentar." };
  } finally {
    try {
      await service.rpc("assistant_settle_budget", {
        p_user_id: userId,
        p_month: month,
        p_reserved_usd: BUDGET_RESERVE_PER_MESSAGE_USD,
        p_actual_cost_usd: response?.costUsd ?? 0,
        p_prompt_tokens: response?.promptTokens ?? 0,
        p_completion_tokens: response?.completionTokens ?? 0,
        p_total_tokens: response?.totalTokens ?? 0,
        p_reservation_id: requestId,
      });
    } catch {
      // Never mask the chat response if settlement fails transiently.
    }
  }

  // Persist user + assistant messages via service client (always using userId from auth.protect()).
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const { error: insertMsgErr } = await service.from("assistant_messages").insert([
    {
      user_id: userId,
      role: "user",
      content: text,
      metadata: {},
      expires_at: expiresAt,
    },
    {
      user_id: userId,
      role: "assistant",
      content: response.reply,
      metadata: {
        toolCalled: response.toolCalled,
        createdTransactionId: response.createdTransactionId,
        updatedTransactionId: response.updatedTransactionId,
        deletedTransactionId: response.deletedTransactionId,
        pendingAction: response.pendingAction,
        ...(response.cards && response.cards.length > 0 ? { cards: response.cards } : {}),
      },
      expires_at: expiresAt,
    },
  ]);

  if (insertMsgErr) {
    if (!response.didMutate) {
      await releaseClaims();
    } else {
      await service
        .from("assistant_requests")
        .update({ status: "completed", updated_at: new Date().toISOString() })
        .eq("user_id", userId)
        .eq("request_id", requestId);
      revalidateFinancialAndAssistantPages();
    }
    return {
      ok: false,
      error: response.didMutate
        ? "La operación se ejecutó, pero no pudimos guardar los mensajes del chat. Recargá la página para ver el estado actualizado."
        : "No pudimos guardar el historial de la conversación. Intentá nuevamente.",
    };
  }

  // Mark requestId (and actionId if claimed) completed WITHOUT storing response text/amounts.
  const completedIds = claimedActionId ? [requestId, claimedActionId] : [requestId];
  await service
    .from("assistant_requests")
    .update({
      status: "completed",
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId)
    .in("request_id", completedIds);

  if (response.didMutate) {
    revalidateFinancialAndAssistantPages();
  } else {
    revalidatePath("/dashboard/assistant");
  }

  const [messages, usage, memories] = await Promise.all([
    listRecentAssistantMessages(userId),
    getAssistantUsageSummary(userId, budgetUsd, now),
    response.didChangeMemories ? getAssistantMemorySummary(userId) : Promise.resolve(undefined),
  ]);
  const chatOptions = await getAssistantChatOptions(userId, messages, now);

  return { ok: true, messages, usage, chatOptions, ...(memories ? { memories } : {}) };
}

export async function correctAssistantMovementAction(
  input: CorrectMovementInput,
): Promise<AssistantActionResult> {
  const { userId } = await auth.protect();
  const enabled = isAssistantEnabled();
  const participant = enabled ? await getAssistantParticipant(userId) : null;
  const now = new Date();
  const client = createServerSupabaseClient();
  const service = getAssistantServiceClient();

  const result = await runCorrectMovement(
    {
      userId,
      now,
      enabled,
      participant,
      client,
      service,
      apiKey: (process.env.OPENROUTER_API_KEY ?? "").trim(),
    },
    input,
  );

  if (!result.ok) {
    return { ok: false, error: result.error };
  }

  if (!result.unchanged) {
    revalidateFinancialAndAssistantPages();
  }
  const [messages, usage] = await Promise.all([
    listRecentAssistantMessages(userId),
    getAssistantUsageSummary(userId, Number(participant?.monthly_budget_usd) || 1.0, now),
  ]);
  const chatOptions = await getAssistantChatOptions(userId, messages, now);

  if (!result.unchanged && !result.messageSaved) {
    return {
      ok: false,
      error:
        "El movimiento se corrigió correctamente, pero no pudimos guardar el aviso en el chat. Recargá la página para ver el estado actualizado.",
      messages,
      usage,
      chatOptions,
    };
  }

  return { ok: true, messages, usage, chatOptions };
}

export async function transcribeAssistantAudioAction(
  formData: FormData,
): Promise<{ ok: boolean; text?: string; error?: string; usage?: AssistantUsageSummary }> {
  const { userId } = await auth.protect();
  const enabled = isAssistantEnabled();
  if (!enabled) return { ok: false, error: "El asistente no está habilitado." };
  const participant = await getAssistantParticipant(userId);
  if (!participant) return { ok: false, error: "Tu cuenta no está habilitada para el piloto." };
  if (!hasCurrentAssistantConsent(participant)) {
    return { ok: false, error: "Aceptá el consentimiento vigente antes de usar el asistente." };
  }

  if (!(formData instanceof FormData)) {
    return { ok: false, error: "Solicitud de audio inválida." };
  }
  const entry = formData.get("audio");
  if (!(entry instanceof Blob)) {
    return { ok: false, error: "No recibimos ningún archivo de audio." };
  }
  if (entry.size === 0) {
    return { ok: false, error: "El audio está vacío. Grabá un mensaje e intentá nuevamente." };
  }
  if (entry.size > MAX_AUDIO_BYTES) {
    return { ok: false, error: "El audio supera el tamaño máximo permitido (600 KB)." };
  }

  const now = new Date();
  const bytes = new Uint8Array(await entry.arrayBuffer());
  const mime = entry.type || "";

  const result = await runTranscribeAudio(
    {
      userId,
      now,
      enabled,
      participant,
      client: createServerSupabaseClient(),
      service: getAssistantServiceClient(),
      apiKey: (process.env.OPENROUTER_API_KEY ?? "").trim(),
    },
    { bytes, mime },
  );

  const usage = await getAssistantUsageSummary(userId, Number(participant.monthly_budget_usd) || 1.0, now);

  if (!result.ok) {
    return { ok: false, error: result.error, usage };
  }

  return { ok: true, text: result.text, usage };
}

export async function undoAssistantTransactionAction(transactionId: string): Promise<AssistantActionResult> {
  const { userId } = await auth.protect();
  const enabled = isAssistantEnabled();
  const participant = enabled ? await getAssistantParticipant(userId) : null;
  const now = new Date();

  const result = await runUndoMovement(
    {
      userId,
      now,
      enabled,
      participant,
      client: createServerSupabaseClient(),
      service: getAssistantServiceClient(),
      apiKey: (process.env.OPENROUTER_API_KEY ?? "").trim(),
    },
    typeof transactionId === "string" ? transactionId : "",
  );

  if (!result.ok) {
    return { ok: false, error: result.error };
  }

  revalidateFinancialAndAssistantPages();
  const [messages, usage] = await Promise.all([
    listRecentAssistantMessages(userId),
    getAssistantUsageSummary(userId, Number(participant?.monthly_budget_usd) || 1.0, now),
  ]);
  const chatOptions = await getAssistantChatOptions(userId, messages, now);

  if (!result.messageSaved) {
    return {
      ok: false,
      error:
        "El movimiento se deshizo correctamente, pero no pudimos guardar el aviso en el chat. Recargá la página para ver el estado actualizado.",
      messages,
      usage,
      chatOptions,
    };
  }

  return { ok: true, messages, usage, chatOptions };
}

async function authorizeMemoryMutation(): Promise<
  { ok: true; userId: string } | { ok: false; error: string }
> {
  const { userId } = await auth.protect();
  if (!isAssistantEnabled()) return { ok: false, error: "El asistente no está habilitado." };
  const participant = await getAssistantParticipant(userId);
  if (!participant) return { ok: false, error: "Tu cuenta no está habilitada." };
  if (!hasCurrentAssistantConsent(participant)) {
    return { ok: false, error: "Aceptá el consentimiento vigente antes de usar el asistente." };
  }
  return { ok: true, userId };
}

export async function forgetAssistantMemoryAction(
  memoryId: string,
): Promise<{ ok: boolean; error?: string; memories?: AssistantMemorySummary }> {
  const access = await authorizeMemoryMutation();
  if (!access.ok) return access;
  const trimmed = typeof memoryId === "string" ? memoryId.trim() : "";
  if (!UUID_REGEX.test(trimmed)) {
    return { ok: false, error: "Recuerdo inválido." };
  }
  const client = createServerSupabaseClient();
  const res = await forgetAssistantMemory(client, access.userId, trimmed);
  if (!res.ok) return res;
  revalidatePath("/dashboard/assistant");
  revalidatePath("/dashboard/settings");
  return { ok: true, memories: await getAssistantMemorySummary(access.userId) };
}

export async function forgetAssistantConceptAction(
  conceptKey: string,
): Promise<{ ok: boolean; error?: string; memories?: AssistantMemorySummary }> {
  const access = await authorizeMemoryMutation();
  if (!access.ok) return access;
  if (typeof conceptKey !== "string" || !conceptKey.trim()) {
    return { ok: false, error: "Concepto inválido." };
  }
  const client = createServerSupabaseClient();
  const res = await forgetConceptMemories(client, access.userId, conceptKey);
  if (!res.ok) return res;
  revalidatePath("/dashboard/assistant");
  revalidatePath("/dashboard/settings");
  return { ok: true, memories: await getAssistantMemorySummary(access.userId) };
}

export async function forgetAllAssistantMemoriesAction(): Promise<{
  ok: boolean;
  error?: string;
  memories?: AssistantMemorySummary;
}> {
  const access = await authorizeMemoryMutation();
  if (!access.ok) return access;
  const client = createServerSupabaseClient();
  const res = await forgetAllAssistantMemories(client, access.userId);
  if (!res.ok) return res;
  revalidatePath("/dashboard/assistant");
  revalidatePath("/dashboard/settings");
  return { ok: true, memories: await getAssistantMemorySummary(access.userId) };
}
