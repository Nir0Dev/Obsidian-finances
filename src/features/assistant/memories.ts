import type { SupabaseClient } from "@supabase/supabase-js";
import { foldText } from "./resolve.ts";

export type CategoryRuleMemory = {
  id: string;
  memory_type: "category_rule";
  merchant_key: string;
  merchant_label: string;
  kind: "expense" | "income";
  category_id: string;
  updated_at: string;
};

export type DefaultAccountMemory = {
  id: string;
  memory_type: "default_account";
  account_id: string;
  currency_code: "ARS" | "USD";
  updated_at: string;
};

export type ConceptChoiceMemory = {
  id: string;
  memory_type: "concept_choice";
  concept_key: string;
  concept_label: string;
  transaction_id: string;
  included: boolean;
  updated_at: string;
};

export type AssistantMemory = CategoryRuleMemory | DefaultAccountMemory | ConceptChoiceMemory;

export type AssistantMemorySummary = {
  categoryRules: Array<{
    id: string;
    merchantLabel: string;
    kind: "expense" | "income";
    categoryId: string;
    categoryName: string;
  }>;
  defaultAccounts: Array<{
    id: string;
    accountId: string;
    accountName: string;
    currencyCode: "ARS" | "USD";
  }>;
  concepts: Array<{
    conceptKey: string;
    conceptLabel: string;
    includedCount: number;
    excludedCount: number;
  }>;
};

type RawMemoryRow = {
  id: string;
  memory_type: string;
  merchant_key: string | null;
  merchant_label: string | null;
  kind: string | null;
  category_id: string | null;
  account_id: string | null;
  currency_code: string | null;
  concept_key: string | null;
  concept_label: string | null;
  transaction_id: string | null;
  included: boolean | null;
  updated_at: string;
};

const PAGE_SIZE = 500;

export function normalizeMemoryKey(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const key = foldText(value);
  if (key.length < 2 || key.length > 80) return null;
  return key;
}

export function normalizeMemoryLabel(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const label = value.replace(/\s+/g, " ").trim();
  if (label.length < 2 || label.length > 80) return null;
  return label;
}

function parseRawMemory(row: RawMemoryRow): AssistantMemory | null {
  if (
    row.memory_type === "category_rule" &&
    row.merchant_key &&
    row.merchant_label &&
    (row.kind === "expense" || row.kind === "income") &&
    row.category_id
  ) {
    return {
      id: row.id,
      memory_type: "category_rule",
      merchant_key: row.merchant_key,
      merchant_label: row.merchant_label,
      kind: row.kind,
      category_id: row.category_id,
      updated_at: row.updated_at,
    };
  }
  if (
    row.memory_type === "default_account" &&
    row.account_id &&
    (row.currency_code === "ARS" || row.currency_code === "USD")
  ) {
    return {
      id: row.id,
      memory_type: "default_account",
      account_id: row.account_id,
      currency_code: row.currency_code,
      updated_at: row.updated_at,
    };
  }
  if (
    row.memory_type === "concept_choice" &&
    row.concept_key &&
    row.concept_label &&
    row.transaction_id &&
    typeof row.included === "boolean"
  ) {
    return {
      id: row.id,
      memory_type: "concept_choice",
      concept_key: row.concept_key,
      concept_label: row.concept_label,
      transaction_id: row.transaction_id,
      included: row.included,
      updated_at: row.updated_at,
    };
  }
  return null;
}

/** Lists all memories for the authenticated user. Falls back to [] on error so the assistant keeps working. */
export async function listAssistantMemories(
  client: SupabaseClient,
  userId: string,
): Promise<AssistantMemory[]> {
  try {
    const parsed: AssistantMemory[] = [];
    // Read every page: a cap would silently stop applying (and showing) the oldest rules.
    for (let start = 0; ; start += PAGE_SIZE) {
      const { data, error } = await client
        .from("assistant_memories")
        .select(
          "id,memory_type,merchant_key,merchant_label,kind,category_id,account_id,currency_code,concept_key,concept_label,transaction_id,included,updated_at",
        )
        .eq("user_id", userId)
        .order("updated_at", { ascending: false })
        .order("id", { ascending: true })
        .range(start, start + PAGE_SIZE - 1);

      if (error || !Array.isArray(data)) return [];
      for (const row of data as RawMemoryRow[]) {
        const mem = parseRawMemory(row);
        if (mem) parsed.push(mem);
      }
      if (data.length < PAGE_SIZE) return parsed;
    }
  } catch {
    return [];
  }
}

export async function saveCategoryRuleMemory(
  client: SupabaseClient,
  userId: string,
  params: {
    merchantLabel: string;
    kind: "expense" | "income";
    categoryId: string;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const merchantKey = normalizeMemoryKey(params.merchantLabel);
  const merchantLabel = normalizeMemoryLabel(params.merchantLabel);
  if (!merchantKey || !merchantLabel) {
    return { ok: false, error: "El comercio debe tener entre 2 y 80 caracteres." };
  }

  const nowIso = new Date().toISOString();
  const { data: existing, error: findErr } = await client
    .from("assistant_memories")
    .select("id")
    .eq("user_id", userId)
    .eq("memory_type", "category_rule")
    .eq("merchant_key", merchantKey)
    .eq("kind", params.kind)
    .maybeSingle();

  if (findErr) {
    return { ok: false, error: "No pude guardar ese recuerdo en este momento." };
  }

  if (existing?.id) {
    const { error } = await client
      .from("assistant_memories")
      .update({
        merchant_label: merchantLabel,
        category_id: params.categoryId,
        updated_at: nowIso,
      })
      .eq("user_id", userId)
      .eq("id", existing.id);
    return error ? { ok: false, error: "No pude actualizar ese recuerdo." } : { ok: true };
  }

  const { error } = await client.from("assistant_memories").insert({
    user_id: userId,
    memory_type: "category_rule",
    merchant_key: merchantKey,
    merchant_label: merchantLabel,
    kind: params.kind,
    category_id: params.categoryId,
    updated_at: nowIso,
  });

  if (error?.code === "23505") {
    const { error: retryErr } = await client
      .from("assistant_memories")
      .update({
        merchant_label: merchantLabel,
        category_id: params.categoryId,
        updated_at: nowIso,
      })
      .eq("user_id", userId)
      .eq("memory_type", "category_rule")
      .eq("merchant_key", merchantKey)
      .eq("kind", params.kind);
    return retryErr ? { ok: false, error: "No pude actualizar ese recuerdo." } : { ok: true };
  }

  return error ? { ok: false, error: "No pude guardar ese recuerdo." } : { ok: true };
}

export async function saveDefaultAccountMemory(
  client: SupabaseClient,
  userId: string,
  params: {
    accountId: string;
    currencyCode: "ARS" | "USD";
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const nowIso = new Date().toISOString();
  const { data: existing, error: findErr } = await client
    .from("assistant_memories")
    .select("id")
    .eq("user_id", userId)
    .eq("memory_type", "default_account")
    .eq("currency_code", params.currencyCode)
    .maybeSingle();

  if (findErr) {
    return { ok: false, error: "No pude guardar tu cuenta habitual en este momento." };
  }

  if (existing?.id) {
    const { error } = await client
      .from("assistant_memories")
      .update({
        account_id: params.accountId,
        updated_at: nowIso,
      })
      .eq("user_id", userId)
      .eq("id", existing.id);
    return error ? { ok: false, error: "No pude actualizar tu cuenta habitual." } : { ok: true };
  }

  const { error } = await client.from("assistant_memories").insert({
    user_id: userId,
    memory_type: "default_account",
    account_id: params.accountId,
    currency_code: params.currencyCode,
    updated_at: nowIso,
  });

  if (error?.code === "23505") {
    const { error: retryErr } = await client
      .from("assistant_memories")
      .update({
        account_id: params.accountId,
        updated_at: nowIso,
      })
      .eq("user_id", userId)
      .eq("memory_type", "default_account")
      .eq("currency_code", params.currencyCode);
    return retryErr ? { ok: false, error: "No pude actualizar tu cuenta habitual." } : { ok: true };
  }

  return error ? { ok: false, error: "No pude guardar tu cuenta habitual." } : { ok: true };
}

export async function saveConceptChoiceMemories(
  client: SupabaseClient,
  userId: string,
  params: {
    conceptLabel: string;
    choices: Array<{ transactionId: string; included: boolean }>;
  },
): Promise<{ ok: true; savedCount: number } | { ok: false; error: string }> {
  const conceptKey = normalizeMemoryKey(params.conceptLabel);
  const conceptLabel = normalizeMemoryLabel(params.conceptLabel);
  if (!conceptKey || !conceptLabel) {
    return { ok: false, error: "El concepto debe tener entre 2 y 80 caracteres." };
  }

  const uniqueChoices = new Map<string, boolean>();
  for (const choice of params.choices) {
    if (choice.transactionId) uniqueChoices.set(choice.transactionId, Boolean(choice.included));
  }
  if (uniqueChoices.size === 0) {
    return { ok: true, savedCount: 0 };
  }

  const nowIso = new Date().toISOString();
  const txIds = [...uniqueChoices.keys()];
  const { data: existingRows, error: findErr } = await client
    .from("assistant_memories")
    .select("id,transaction_id")
    .eq("user_id", userId)
    .eq("memory_type", "concept_choice")
    .eq("concept_key", conceptKey)
    .in("transaction_id", txIds);

  if (findErr) {
    return { ok: false, error: "No pude guardar la selección para ese concepto." };
  }

  const existingByTx = new Map(
    ((existingRows ?? []) as Array<{ id: string; transaction_id: string }>).map((row) => [row.transaction_id, row.id]),
  );

  const fresh = [...uniqueChoices].filter(([transactionId]) => !existingByTx.has(transactionId));
  const updateIds = (included: boolean) =>
    [...uniqueChoices].flatMap(([transactionId, value]) => {
      const id = existingByTx.get(transactionId);
      return id && value === included ? [id] : [];
    });

  if (fresh.length > 0) {
    const { error } = await client.from("assistant_memories").insert(
      fresh.map(([transactionId, included]) => ({
        user_id: userId,
        memory_type: "concept_choice",
        concept_key: conceptKey,
        concept_label: conceptLabel,
        transaction_id: transactionId,
        included,
        updated_at: nowIso,
      })),
    );
    if (error) return { ok: false, error: "No pude guardar la selección para ese concepto." };
  }

  for (const included of [true, false]) {
    const ids = updateIds(included);
    if (ids.length === 0) continue;
    const { error } = await client
      .from("assistant_memories")
      .update({ concept_label: conceptLabel, included, updated_at: nowIso })
      .eq("user_id", userId)
      .in("id", ids);
    if (error) return { ok: false, error: "No pude actualizar la selección para ese concepto." };
  }

  return { ok: true, savedCount: uniqueChoices.size };
}

export async function forgetAssistantMemory(
  client: SupabaseClient,
  userId: string,
  memoryId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await client
    .from("assistant_memories")
    .delete()
    .eq("user_id", userId)
    .eq("id", memoryId);

  return error ? { ok: false, error: "No pude olvidar ese recuerdo." } : { ok: true };
}

export async function forgetConceptMemories(
  client: SupabaseClient,
  userId: string,
  conceptKey: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const normalized = normalizeMemoryKey(conceptKey);
  if (!normalized) {
    return { ok: false, error: "Concepto inválido." };
  }
  const { error } = await client
    .from("assistant_memories")
    .delete()
    .eq("user_id", userId)
    .eq("memory_type", "concept_choice")
    .eq("concept_key", normalized);

  return error ? { ok: false, error: "No pude olvidar ese concepto." } : { ok: true };
}

export async function forgetAllAssistantMemories(
  client: SupabaseClient,
  userId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await client
    .from("assistant_memories")
    .delete()
    .eq("user_id", userId);

  return error ? { ok: false, error: "No pude olvidar los recuerdos." } : { ok: true };
}

export function summarizeAssistantMemories(
  memories: AssistantMemory[],
  accounts: Array<{ id: string; name: string }>,
  categories: Array<{ id: string; name: string }>,
): AssistantMemorySummary {
  const accountNames = new Map(accounts.map((a) => [a.id, a.name]));
  const categoryNames = new Map(categories.map((c) => [c.id, c.name]));

  const categoryRules: AssistantMemorySummary["categoryRules"] = [];
  const defaultAccounts: AssistantMemorySummary["defaultAccounts"] = [];
  const conceptsByKey = new Map<
    string,
    { conceptKey: string; conceptLabel: string; includedCount: number; excludedCount: number }
  >();

  for (const memory of memories) {
    if (memory.memory_type === "category_rule") {
      const categoryName = categoryNames.get(memory.category_id);
      if (!categoryName) continue;
      categoryRules.push({
        id: memory.id,
        merchantLabel: memory.merchant_label,
        kind: memory.kind,
        categoryId: memory.category_id,
        categoryName,
      });
    } else if (memory.memory_type === "default_account") {
      const accountName = accountNames.get(memory.account_id);
      if (!accountName) continue;
      defaultAccounts.push({
        id: memory.id,
        accountId: memory.account_id,
        accountName,
        currencyCode: memory.currency_code,
      });
    } else if (memory.memory_type === "concept_choice") {
      const entry = conceptsByKey.get(memory.concept_key) ?? {
        conceptKey: memory.concept_key,
        conceptLabel: memory.concept_label,
        includedCount: 0,
        excludedCount: 0,
      };
      if (memory.included) entry.includedCount++;
      else entry.excludedCount++;
      conceptsByKey.set(memory.concept_key, entry);
    }
  }

  return {
    categoryRules,
    defaultAccounts,
    concepts: [...conceptsByKey.values()],
  };
}
