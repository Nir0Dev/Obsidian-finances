import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OpenRouterClient } from "./openrouter.ts";
import { EMBEDDING_MODEL } from "./openrouter.ts";

export type EmbeddingSourceType = "transaction" | "goal" | "fixed_expense";

export type EmbeddingSourceItem = {
  sourceType: EmbeddingSourceType;
  sourceId: string;
  text: string;
};

export type SyncEmbeddingsResult = {
  indexedCount: number;
  skippedCount: number;
  unindexedCount: number;
  tokensUsed: number;
  costUsd: number;
};

const PAGE_SIZE = 500;

/**
 * Builds the sanitized text to index for semantic search.
 * Plan privacy rule: ONLY note + category for transactions; names for goals and fixed expenses.
 * NEVER amounts, accounts, or dates.
 */
export function buildTransactionIndexText(note: string | null | undefined, categoryName: string | null | undefined): string {
  const parts = [note?.trim(), categoryName?.trim()].filter((v): v is string => Boolean(v && v.length > 0));
  return parts.join(" · ");
}

export function hashIndexText(text: string): string {
  return createHash("sha256").update(text.trim().toLowerCase(), "utf8").digest("hex");
}

export function formatPgVector(vector: readonly number[]): string {
  return `[${vector.map((n) => (Number.isFinite(n) ? Number(n).toFixed(6) : "0")).join(",")}]`;
}

async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => Promise<{ data: unknown[] | null; error: unknown }>,
): Promise<T[]> {
  const all: T[] = [];
  for (let start = 0; ; start += PAGE_SIZE) {
    const { data, error } = await fetchPage(start, start + PAGE_SIZE - 1);
    if (error) throw error;
    const rows = (data ?? []) as T[];
    all.push(...rows);
    if (rows.length < PAGE_SIZE) break;
  }
  return all;
}

export async function syncUserEmbeddings(params: {
  client: SupabaseClient;
  userId: string;
  aiClient: OpenRouterClient;
  batchSize?: number;
}): Promise<SyncEmbeddingsResult> {
  const { client, userId, aiClient, batchSize = 32 } = params;

  const [txRows, catRows, goalRows, fixedRows, existingRows] = await Promise.all([
    fetchAllPages<{ id: string; note: string | null; category_id: string | null }>((from, to) =>
      Promise.resolve(
        client
          .from("transactions")
          .select("id,note,category_id")
          .eq("user_id", userId)
          .in("kind", ["income", "expense"])
          .order("id", { ascending: true })
          .range(from, to),
      ),
    ),
    fetchAllPages<{ id: string; name: string }>((from, to) =>
      Promise.resolve(
        client
          .from("categories")
          .select("id,name")
          .eq("user_id", userId)
          .order("id", { ascending: true })
          .range(from, to),
      ),
    ),
    fetchAllPages<{ id: string; name: string }>((from, to) =>
      Promise.resolve(
        client
          .from("savings_goals")
          .select("id,name")
          .eq("user_id", userId)
          .order("id", { ascending: true })
          .range(from, to),
      ),
    ),
    fetchAllPages<{ id: string; name: string }>((from, to) =>
      Promise.resolve(
        client
          .from("fixed_expenses")
          .select("id,name")
          .eq("user_id", userId)
          .order("id", { ascending: true })
          .range(from, to),
      ),
    ),
    fetchAllPages<{ source_type: string; source_id: string; content_hash: string; model: string }>((from, to) =>
      Promise.resolve(
        client
          .from("assistant_embeddings")
          .select("source_type,source_id,content_hash,model")
          .eq("user_id", userId)
          .order("source_id", { ascending: true })
          .range(from, to),
      ),
    ),
  ]);

  const catNames = new Map<string, string>(catRows.map((c) => [c.id, c.name]));

  const items: EmbeddingSourceItem[] = [];
  for (const tx of txRows) {
    const text = buildTransactionIndexText(tx.note, tx.category_id ? catNames.get(tx.category_id) : null);
    if (text) items.push({ sourceType: "transaction", sourceId: tx.id, text });
  }
  for (const goal of goalRows) {
    if (goal.name?.trim()) items.push({ sourceType: "goal", sourceId: goal.id, text: goal.name.trim() });
  }
  for (const fx of fixedRows) {
    if (fx.name?.trim()) items.push({ sourceType: "fixed_expense", sourceId: fx.id, text: fx.name.trim() });
  }

  const existingMap = new Map<string, { hash: string; model: string }>();
  for (const row of existingRows) {
    existingMap.set(`${row.source_type}:${row.source_id}`, { hash: row.content_hash, model: row.model });
  }

  const toEmbed: Array<EmbeddingSourceItem & { hash: string }> = [];
  let skippedCount = 0;

  for (const item of items) {
    const hash = hashIndexText(item.text);
    const prev = existingMap.get(`${item.sourceType}:${item.sourceId}`);
    if (prev && prev.hash === hash && prev.model === EMBEDDING_MODEL.id) {
      skippedCount++;
    } else {
      toEmbed.push({ ...item, hash });
    }
  }

  let indexedCount = 0;
  let unindexedCount = 0;
  let tokensUsed = 0;
  let costUsd = 0;

  for (let i = 0; i < toEmbed.length; i += batchSize) {
    const chunk = toEmbed.slice(i, i + batchSize);
    try {
      const embedded = await aiClient.embed(chunk.map((c) => c.text));
      tokensUsed += embedded.usage.totalTokens;
      costUsd += embedded.usage.costUsd;

      const rows = chunk.map((item, idx) => ({
        user_id: userId,
        source_type: item.sourceType,
        source_id: item.sourceId,
        transaction_id: item.sourceType === "transaction" ? item.sourceId : null,
        goal_id: item.sourceType === "goal" ? item.sourceId : null,
        fixed_expense_id: item.sourceType === "fixed_expense" ? item.sourceId : null,
        model: EMBEDDING_MODEL.id,
        content_hash: item.hash,
        content_text: item.text,
        embedding: formatPgVector(embedded.vectors[idx]),
        updated_at: new Date().toISOString(),
      }));

      const { error } = await client
        .from("assistant_embeddings")
        .upsert(rows, { onConflict: "user_id,source_type,source_id" });
      if (error) {
        unindexedCount += chunk.length;
      } else {
        indexedCount += chunk.length;
      }
    } catch {
      unindexedCount += chunk.length;
    }
  }

  return { indexedCount, skippedCount, unindexedCount, tokensUsed, costUsd };
}
