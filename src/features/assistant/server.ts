import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createServiceSupabaseClient } from "@/lib/supabase/service";
import { listOwnAccounts } from "@/features/accounts/accounts";
import { listOwnCategories } from "@/features/categories/categories";
import { dashboardMonth } from "@/features/overview/dashboard-month";
import {
  listAssistantMemories,
  summarizeAssistantMemories,
  type AssistantMemorySummary,
} from "./memories";
import type { PendingAssistantAction } from "./tools";

export { CURRENT_CONSENT_VERSION, hasCurrentAssistantConsent } from "./consent";
export const BUDGET_RESERVE_PER_MESSAGE_USD = 0.02;

export type AssistantParticipant = {
  user_id: string;
  enabled: boolean;
  consented_at: string | null;
  consent_version: string | null;
  monthly_budget_usd: string;
};

export type AssistantUsageSummary = {
  month: string;
  costUsd: number;
  budgetUsd: number;
  totalTokens: number;
  requestsCount: number;
  exhausted: boolean;
  resetDateLabel: string;
};

export type StoredAssistantMessage = {
  id: string;
  seq?: number;
  role: "user" | "assistant";
  content: string;
  created_at: string;
  metadata: {
    toolCalled?: string | null;
    createdTransactionId?: string;
    updatedTransactionId?: string;
    deletedTransactionId?: string;
    undone?: boolean;
    pendingAction?: PendingAssistantAction | null;
  };
};

export function isAssistantEnabled(): boolean {
  const raw = (process.env.ASSISTANT_ENABLED ?? "").trim().toLowerCase();
  return raw === "true" || raw === "1" || raw === "yes";
}

export function nextMonthResetLabel(monthValue: string): string {
  const [yearStr, monthStr] = monthValue.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${nextYear}-${String(nextMonth).padStart(2, "0")}-01T12:00:00-03:00`));
}

export async function getAssistantParticipant(userId: string): Promise<AssistantParticipant | null> {
  if (!isAssistantEnabled()) return null;
  try {
    const client = createServerSupabaseClient();
    const { data, error } = await client
      .from("assistant_participants")
      .select("user_id,enabled,consented_at,consent_version,monthly_budget_usd::text")
      .eq("user_id", userId)
      .maybeSingle();
    if (error || !data || !data.enabled) return null;
    return data as AssistantParticipant;
  } catch {
    return null;
  }
}

export async function isAssistantParticipant(userId: string): Promise<boolean> {
  const participant = await getAssistantParticipant(userId);
  return participant !== null;
}

export async function getAssistantUsageSummary(
  userId: string,
  budgetUsd: number,
  now = new Date(),
): Promise<AssistantUsageSummary> {
  const currentMonth = dashboardMonth(undefined, now).value;
  const client = createServerSupabaseClient();
  const { data } = await client
    .from("assistant_usage")
    .select("cost_usd::text,reserved_usd::text,total_tokens,requests_count")
    .eq("user_id", userId)
    .eq("month", currentMonth)
    .maybeSingle();

  const costUsd = Number(data?.cost_usd ?? 0);
  const reservedUsd = Number(data?.reserved_usd ?? 0);
  return {
    month: currentMonth,
    costUsd: Number.isFinite(costUsd) ? costUsd : 0,
    budgetUsd,
    totalTokens: Number(data?.total_tokens ?? 0),
    requestsCount: Number(data?.requests_count ?? 0),
    exhausted: costUsd + reservedUsd >= budgetUsd,
    resetDateLabel: nextMonthResetLabel(currentMonth),
  };
}

export async function cleanupUserExpiredMessages(userId: string): Promise<void> {
  try {
    const service = createServiceSupabaseClient();
    await service.rpc("assistant_cleanup_user_expired_messages", { p_user_id: userId });
  } catch {
    // Best-effort per-user cleanup alongside pg_cron and RLS filter.
  }
}

export async function listRecentAssistantMessages(userId: string): Promise<StoredAssistantMessage[]> {
  await cleanupUserExpiredMessages(userId);
  const client = createServerSupabaseClient();
  // Fetch the 50 MOST RECENT messages with deterministic seq tie-breaker, then return in chronological order.
  const { data, error } = await client
    .from("assistant_messages")
    .select("id,seq,role,content,metadata,created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .order("seq", { ascending: false })
    .limit(50);

  if (error || !data) return [];
  return (data as StoredAssistantMessage[]).reverse();
}

export async function getAssistantMemorySummary(userId: string): Promise<AssistantMemorySummary> {
  const client = createServerSupabaseClient();
  const [memories, accounts, categories] = await Promise.all([
    listAssistantMemories(client, userId),
    listOwnAccounts(client, userId),
    listOwnCategories(client, userId),
  ]);
  return summarizeAssistantMemories(memories, accounts, categories);
}

export function getAssistantServiceClient() {
  return createServiceSupabaseClient();
}
