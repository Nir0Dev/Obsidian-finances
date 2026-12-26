import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createServiceSupabaseClient } from "@/lib/supabase/service";
import { listOwnAccounts } from "@/features/accounts/accounts";
import { listOwnCategories } from "@/features/categories/categories";
import { dashboardMonth } from "@/features/overview/dashboard-month";
import { parseAssistantCards, type AssistantCard } from "./cards";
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
    cards?: AssistantCard[];
  };
};

export type AssistantMovementSnapshot = {
  transactionId: string;
  kind: "expense" | "income";
  amount: string;
  currency: "ARS" | "USD";
  accountId: string | null;
  accountName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  dateISO: string;
  note: string | null;
  exists: boolean;
  canEdit: boolean;
};

export type AssistantChatOptions = {
  accounts: Array<{ id: string; name: string; currency_code: "ARS" | "USD"; kind: string }>;
  categories: Array<{ id: string; name: string; kind: "expense" | "income" }>;
  movementStates: Record<string, AssistantMovementSnapshot>;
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
  return (data as StoredAssistantMessage[]).reverse().map((msg) => {
    const rawCards = msg.metadata?.cards;
    const cards = rawCards ? parseAssistantCards(rawCards) : [];
    return {
      ...msg,
      metadata: {
        ...msg.metadata,
        ...(cards.length > 0 ? { cards } : { cards: undefined }),
      },
    };
  });
}

export async function getAssistantChatOptions(
  userId: string,
  messages: StoredAssistantMessage[],
  now = new Date(),
): Promise<AssistantChatOptions> {
  const client = createServerSupabaseClient();
  const [accounts, categories] = await Promise.all([
    listOwnAccounts(client, userId),
    listOwnCategories(client, userId),
  ]);

  const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const txIds = new Set<string>();
  const addUuid = (id: unknown) => {
    if (typeof id === "string" && UUID_REGEX.test(id)) txIds.add(id);
  };
  for (const m of messages) {
    addUuid(m.metadata?.createdTransactionId);
    addUuid(m.metadata?.updatedTransactionId);
    for (const card of m.metadata?.cards ?? []) {
      if (card.type === "movement") addUuid(card.transactionId);
    }
  }

  const movementStates: Record<string, AssistantMovementSnapshot> = {};
  if (txIds.size > 0) {
    const idList = [...txIds];
    const [txRes, opRes] = await Promise.all([
      client
        .from("transactions")
        .select("id,kind,amount::text,currency_code,account_id,category_id,note,occurred_at")
        .eq("user_id", userId)
        .in("id", idList),
      client
        .from("assistant_operations")
        .select("transaction_id,created_at")
        .eq("user_id", userId)
        .in("transaction_id", idList),
    ]);

    if (!txRes.error && !opRes.error) {
      const accMap = new Map(accounts.map((a) => [a.id, a]));
      const catMap = new Map(categories.map((c) => [c.id, c]));
      const opMap = new Map<string, string>();
      for (const op of (opRes.data ?? []) as Array<{ transaction_id: string | null; created_at: string }>) {
        if (op.transaction_id) {
          const prev = opMap.get(op.transaction_id);
          if (!prev || op.created_at > prev) opMap.set(op.transaction_id, op.created_at);
        }
      }

      const txMap = new Map(
        ((txRes.data ?? []) as Array<{
          id: string;
          kind: "expense" | "income";
          amount: string;
          currency_code: "ARS" | "USD";
          account_id: string | null;
          category_id: string | null;
          note: string | null;
          occurred_at: string;
        }>).map((tx) => [tx.id, tx]),
      );

      const dayFmt = new Intl.DateTimeFormat("sv-SE", {
        timeZone: "America/Argentina/Buenos_Aires",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      });

      for (const txId of idList) {
        const tx = txMap.get(txId);
        const opCreatedAt = opMap.get(txId);
        const within24h = Boolean(opCreatedAt && now.getTime() - Date.parse(opCreatedAt) <= 24 * 60 * 60 * 1000);
        if (!tx) {
          movementStates[txId] = {
            transactionId: txId,
            kind: "expense",
            amount: "0.00",
            currency: "ARS",
            accountId: null,
            accountName: null,
            categoryId: null,
            categoryName: null,
            dateISO: "",
            note: null,
            exists: false,
            canEdit: false,
          };
        } else {
          movementStates[txId] = {
            transactionId: tx.id,
            kind: tx.kind,
            amount: tx.amount,
            currency: tx.currency_code,
            accountId: tx.account_id,
            accountName: tx.account_id ? (accMap.get(tx.account_id)?.name ?? null) : null,
            categoryId: tx.category_id,
            categoryName: tx.category_id ? (catMap.get(tx.category_id)?.name ?? null) : null,
            dateISO: dayFmt.format(new Date(tx.occurred_at)),
            note: tx.note,
            exists: true,
            canEdit: within24h,
          };
        }
      }
    }
  }

  return {
    accounts: accounts.map((a) => ({
      id: a.id,
      name: a.name,
      currency_code: a.currency_code as "ARS" | "USD",
      kind: a.kind,
    })),
    categories: categories.map((c) => ({
      id: c.id,
      name: c.name,
      kind: c.kind as "expense" | "income",
    })),
    movementStates,
  };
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
