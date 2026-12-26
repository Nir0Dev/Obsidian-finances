import type { SupabaseClient } from "@supabase/supabase-js";
import { parseAccountId } from "../accounts/accounts.ts";
import { parsePositiveAmount } from "../../lib/money.ts";
import { normalizeImportCard, type ImportCard } from "./import-card.ts";
import type {
  CsvPreviewRow,
  SeededImportAccount,
  SeededImportCategory,
} from "./finance-csv-import.ts";

export type ImportAccount = {
  id: string;
  name: string;
  currency_code: string;
  kind?: string;
  opening_balance?: string;
  card?: ImportCard;
};

export type ImportCategory = {
  id: string;
  name: string;
  kind: string;
  icon?: string | null;
  icon_color?: string | null;
};

export type ImportMovement = {
  kind: string;
  account_id: string | null;
  transfer_account_id: string | null;
  category_id: string | null;
  currency_code: string;
  amount: string;
  occurred_at: string;
  note: string | null;
};

export function movementKey(row: ImportMovement) {
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(row.occurred_at));
  return JSON.stringify([
    row.kind,
    row.account_id ?? null,
    row.transfer_account_id ?? null,
    row.category_id ?? null,
    row.currency_code,
    parsePositiveAmount(row.amount),
    date,
    row.note?.trim() || null,
  ]);
}

export async function readImportContext(client: SupabaseClient, userId: string) {
  async function read<T>(table: string, fields: string) {
    const rows: T[] = [];
    for (let start = 0; ; start += 500) {
      const { data, error } = await client.from(table).select(fields).eq("user_id", userId).order("id").range(start, start + 499);
      if (error) throw new Error("No pudimos consultar tus cuentas o categorías.");
      rows.push(...(data ?? []) as T[]);
      if (!data || data.length < 500) return rows;
    }
  }
  const [accounts, categories] = await Promise.all([
    read<ImportAccount>("accounts", "id,name,currency_code,kind,opening_balance::text"),
    read<ImportCategory>("categories", "id,name,kind,icon,icon_color"),
  ]);
  return { accounts, categories };
}

export async function markImportDuplicates(client: SupabaseClient, userId: string, resolved: ReturnType<typeof resolveImportRows>) {
  const valid = resolved.filter(item => item.row.issues.length === 0);
  const keys = new Set<string>();
  if (valid.length) {
    const dates = valid.map(item => item.row.date).sort();
    const end = new Date(`${dates.at(-1)}T12:00:00Z`);
    end.setUTCDate(end.getUTCDate() + 1);
    for (let start = 0; ; start += 500) {
      const { data, error } = await client.from("transactions")
        .select("kind,account_id,transfer_account_id,category_id,currency_code,amount::text,occurred_at,note")
        .eq("user_id", userId).gte("occurred_at", `${dates[0]}T00:00:00-03:00`)
        .lt("occurred_at", `${end.toISOString().slice(0, 10)}T00:00:00-03:00`).order("id").range(start, start + 499);
      if (error) throw new Error("No pudimos revisar los posibles duplicados.");
      for (const row of (data ?? []) as ImportMovement[]) keys.add(movementKey(row));
      if (!data || data.length < 500) break;
    }
  }
  return resolved.map(({ row, movement }) => {
    if (row.issues.length) return row;
    const key = movementKey(movement);
    const duplicate = keys.has(key);
    keys.add(key);
    return { ...row, duplicate };
  });
}

function normalizeName(value: string): string {
  return value.trim().toLocaleLowerCase("es-AR");
}

function stripCurrencySuffix(name: string, currency: string): string {
  const trimmed = name.trim();
  const suffixPattern = new RegExp(`(?:\\s*\\(${currency}\\)|\\s+${currency})$`, "i");
  return trimmed.replace(suffixPattern, "").trim();
}

function matchOwn<T extends { id: string; name: string }>(value: string, options: T[]): T | undefined {
  const exact = options.find(item => item.id === value);
  if (exact) return exact;
  const matches = options.filter(item => normalizeName(item.name) === normalizeName(value));
  return matches.length === 1 ? matches[0] : undefined;
}

function matchOwnAccount(value: string, currency: string, currencyAccounts: ImportAccount[]): ImportAccount | undefined {
  const direct = matchOwn(value, currencyAccounts);
  if (direct) return direct;
  const base = normalizeName(stripCurrencySuffix(value, currency));
  if (!base) return undefined;
  const variantMatches = currencyAccounts.filter(item => {
    const itemNorm = normalizeName(item.name);
    return itemNorm === base ||
      itemNorm === `${base} (${currency.toLowerCase()})` ||
      itemNorm === `${base} ${currency.toLowerCase()}` ||
      normalizeName(stripCurrencySuffix(item.name, currency)) === base;
  });
  return variantMatches.length === 1 ? variantMatches[0] : undefined;
}

// Both preview and confirmation use this validation; IDs from a file are never ownership proof.
export function resolveImportRows(rows: CsvPreviewRow[], accounts: ImportAccount[], categories: ImportCategory[]) {
  return rows.map(row => {
    const issues: string[] = [];
    const amount = parsePositiveAmount(row.amount);
    if (!amount) issues.push("Importe positivo con hasta dos decimales requerido.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !Number.isFinite(Date.parse(`${row.date}T12:00:00Z`)) || new Date(`${row.date}T12:00:00Z`).toISOString().slice(0, 10) !== row.date) issues.push("Fecha inválida.");
    if (!["income", "expense", "transfer"].includes(row.kind)) issues.push("Elegí ingreso, gasto o transferencia.");
    if (!["ARS", "USD"].includes(row.currency)) issues.push("Moneda inválida.");
    if (row.description.length > 240) issues.push("Descripción de hasta 240 caracteres.");

    const currencyAccounts = accounts.filter(account => account.currency_code === row.currency);
    const hasAccount = row.account.trim().length > 0;
    const hasDestination = row.destination.trim().length > 0;
    const account = hasAccount ? matchOwnAccount(row.account, row.currency, currencyAccounts) : undefined;
    const target = row.kind === "transfer" && hasDestination
      ? matchOwnAccount(row.destination, row.currency, currencyAccounts)
      : undefined;
    const category = row.kind !== "transfer" ? matchOwn(row.category, categories.filter(item => item.kind === row.kind)) : undefined;

    if (hasAccount && (!account || account.currency_code !== row.currency)) {
      issues.push("Elegí una cuenta propia de la moneda indicada; resolvé nombres ambiguos.");
    }
    if (row.kind === "transfer") {
      if (hasDestination && (!target || target.currency_code !== row.currency)) {
        issues.push("Elegí otro destino propio de la misma moneda.");
      } else if (account && target && target.id === account.id) {
        issues.push("Elegí otro destino propio de la misma moneda.");
      }
      if (row.category.trim()) issues.push("Una transferencia no lleva categoría.");
    } else {
      if (!category) issues.push("Elegí una categoría propia compatible; resolvé nombres ambiguos.");
      if (hasDestination) issues.push("Solo una transferencia lleva destino.");
    }

    const movement: ImportMovement = {
      kind: row.kind,
      account_id: account?.id ?? null,
      transfer_account_id: target?.id ?? null,
      category_id: category?.id ?? null,
      currency_code: row.currency,
      amount: amount ?? "",
      occurred_at: `${row.date}T12:00:00-03:00`,
      note: row.description.trim() || null,
    };
    return {
      row: {
        ...row,
        account: account?.id ?? (hasAccount ? row.account : ""),
        destination: target?.id ?? (hasDestination ? row.destination : ""),
        category: category?.id ?? row.category,
        issues,
      },
      movement,
    };
  });
}

export function importErrorMessage(code?: string) {
  if (code === "PGRST202" || code === "42P01") return "La importación necesita aplicar la migración de portabilidad. Todavía no se guardó nada.";
  if (code === "23505") return "Se detectaron duplicados o cambió el lote. Volvé a revisar antes de confirmar.";
  if (code === "42501") return "No tenés permiso para importar estas filas. Volvé a iniciar sesión.";
  return "No se pudo importar el lote. Revisá las filas antes de reintentar; si se perdió la conexión, usá el mismo lote.";
}

export async function saveImportBatch(client: SupabaseClient, batchId: string, rows: ImportMovement[], allowDuplicates: boolean) {
  if (!parseAccountId(batchId) || rows.length === 0 || rows.length > 1000) throw new Error("Lote inválido.");
  const { data, error } = await client.rpc("import_finance_movements", {
    p_batch_id: batchId, p_rows: rows, p_allow_duplicates: allowDuplicates,
  });
  if (error) throw new Error(importErrorMessage(error.code));
  return data as { count: number; already_saved: boolean };
}

export type PlannedNewAccount = {
  id: string;
  name: string;
  currency_code: string;
  kind: string;
  opening_balance: string;
  card?: ImportCard;
};

export type PlannedNewCategory = {
  id: string;
  name: string;
  kind: string;
  icon: string | null;
  icon_color: string | null;
};

// Build a proposal without writing. File names never establish ownership.
export function planImport(
  rows: CsvPreviewRow[],
  accounts: ImportAccount[],
  categories: ImportCategory[],
  seededAccounts: SeededImportAccount[] = [],
  seededCategories: SeededImportCategory[] = [],
) {
  const allAccounts: ImportAccount[] = [...accounts];
  const allCategories: ImportCategory[] = [...categories];
  const newAccounts: PlannedNewAccount[] = [];
  const newCategories: PlannedNewCategory[] = [];
  const seededAccountIds = new Set<string>();
  const seededCategoryIds = new Set<string>();
  const uuid = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

  for (const seeded of seededAccounts) {
    const trimmed = seeded.name.trim();
    if (!trimmed || trimmed.length > 120) continue;
    const currencyAccounts = allAccounts.filter(a => a.currency_code === seeded.currency_code);
    if (matchOwnAccount(trimmed, seeded.currency_code, currencyAccounts)) continue;
    const account: PlannedNewAccount = {
      id: crypto.randomUUID(),
      name: trimmed,
      currency_code: seeded.currency_code,
      kind: seeded.kind,
      opening_balance: seeded.opening_balance || "0.00",
      ...(seeded.kind === "credit" ? { card: normalizeImportCard(seeded.card ?? {}, trimmed) } : {}),
    };
    newAccounts.push(account);
    allAccounts.push(account);
    seededAccountIds.add(account.id);
  }

  for (const seeded of seededCategories) {
    const trimmed = seeded.name.trim();
    if (!trimmed || trimmed.length > 120) continue;
    if (allCategories.some(c => c.kind === seeded.kind && normalizeName(c.name) === normalizeName(trimmed))) continue;
    const category: PlannedNewCategory = {
      id: crypto.randomUUID(),
      name: trimmed,
      kind: seeded.kind,
      icon: seeded.icon ?? null,
      icon_color: seeded.icon_color ?? null,
    };
    newCategories.push(category);
    allCategories.push(category);
    seededCategoryIds.add(category.id);
  }

  for (const row of rows) {
    if (row.issues.length) continue;
    if (row.currency !== "ARS" && row.currency !== "USD") continue;
    for (const rawName of [row.account, ...(row.kind === "transfer" ? [row.destination] : [])]) {
      const name = rawName.trim();
      if (!name || name.length > 120 || uuid.test(name) || allAccounts.some(a => a.id === name)) continue;
      const currencyAccounts = allAccounts.filter(a => a.currency_code === row.currency);
      if (matchOwnAccount(name, row.currency, currencyAccounts)) continue;

      // Multi-currency account (e.g. ARQ defined in USD, movement in ARS): create a currency-scoped variant.
      const base = stripCurrencySuffix(name, row.currency);
      const otherCurrency = allAccounts.find(
        a => a.currency_code !== row.currency &&
          normalizeName(stripCurrencySuffix(a.name, a.currency_code)) === normalizeName(base),
      );
      const variantName = otherCurrency && normalizeName(name) === normalizeName(base)
        ? `${base} (${row.currency})`
        : name;
      const account: PlannedNewAccount = {
        id: crypto.randomUUID(),
        name: variantName,
        currency_code: row.currency,
        kind: otherCurrency?.kind && ["cash", "bank", "credit", "investment", "wallet", "other"].includes(otherCurrency.kind)
          ? otherCurrency.kind
          : "other",
        opening_balance: "0.00",
        // Same plastic, other currency: the limit is per currency, so it is not copied.
        ...(otherCurrency?.kind === "credit"
          ? { card: normalizeImportCard({ ...otherCurrency.card, credit_limit: "" }, name) }
          : {}),
      };
      newAccounts.push(account);
      allAccounts.push(account);
    }

    if (
      row.kind !== "transfer" &&
      row.category.trim() &&
      row.category.length <= 120 &&
      !uuid.test(row.category) &&
      !allCategories.some(c => c.id === row.category || (c.kind === row.kind && normalizeName(c.name) === normalizeName(row.category)))
    ) {
      const category: PlannedNewCategory = {
        id: crypto.randomUUID(),
        name: row.category.trim(),
        kind: row.kind,
        icon: null,
        icon_color: null,
      };
      newCategories.push(category);
      allCategories.push(category);
    }
  }

  const resolved = resolveImportRows(rows, allAccounts, allCategories);
  resolved.forEach(({ row }, index) => { row.issues = [...new Set([...rows[index].issues, ...row.issues])]; });
  const valid = resolved.filter(item => !item.row.issues.length);
  const accountIds = new Set(valid.flatMap(item => [item.movement.account_id, item.movement.transfer_account_id]).filter(Boolean));
  const categoryIds = new Set(valid.map(item => item.movement.category_id).filter(Boolean));
  return {
    resolved,
    newAccounts: newAccounts.filter(a => seededAccountIds.has(a.id) || accountIds.has(a.id)),
    newCategories: newCategories.filter(c => seededCategoryIds.has(c.id) || categoryIds.has(c.id)),
  };
}
