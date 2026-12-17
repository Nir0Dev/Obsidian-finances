"use server";

import { parseAccountInput } from "@/features/accounts/accounts";
import { auth, currentUser } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { readFinanceFile } from "@/features/data-portability/finance-file";
import { inferOwnerFromRows } from "@/features/data-portability/import-owner";
import { translateOwnTransfers } from "@/features/data-portability/transfer-translator";
import { buildObsidianTemplateCsv } from "@/features/data-portability/template-csv-builder";
import {
  planImport,
  readImportContext,
  resolveImportRows,
  markImportDuplicates,
  type ImportAccount,
  type ImportCategory,
} from "@/features/data-portability/finance-import";
import { previewFinanceCsv, type CsvPreviewRow, type CsvPreviewState } from "@/features/data-portability/finance-csv-import";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const emptyPreview = { rows: [], totalRows: 0, invalidRows: 0, skippedAccountRows: 0 };

export async function autoImportFileAction(_previous: CsvPreviewState, form: FormData): Promise<CsvPreviewState> {
  const { userId } = await auth.protect();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0 || file.size > 2_000_000) {
    return { status: "error", message: "Elegí un CSV, XLSX o XLS de hasta 2 MB.", ...emptyPreview };
  }
  try {
    const [preview, clerkUser] = await Promise.all([
      readFinanceFile(file.name, new Uint8Array(await file.arrayBuffer())),
      currentUser().catch(() => null),
    ]);
    const clerkOwner = clerkUser?.fullName ?? [clerkUser?.firstName, clerkUser?.lastName].filter(Boolean).join(" ");
    const detectedOwner = inferOwnerFromRows(preview.rows) || clerkOwner;
    const client = createServerSupabaseClient();
    const { accounts, categories } = await readImportContext(client, userId);
    const plan = planImport(
      preview.rows,
      accounts,
      categories,
      preview.seededAccounts,
      preview.seededCategories,
    );
    const resolved = plan.resolved;
    resolved.forEach(({ row }, index) => {
      row.issues = [...new Set([...preview.rows[index].issues, ...row.issues])];
    });

    const allAccounts = [...accounts, ...plan.newAccounts];
    const translated = translateOwnTransfers(
      resolved.map(item => item.row),
      detectedOwner,
      allAccounts,
    );

    const invalidRows = translated.rows.filter(row => row.issues.length > 0);
    const opDuplicates = translated.rows.filter(row => row.issues.length === 0 && row.duplicate);
    const readyRows = translated.rows.filter(row => row.issues.length === 0 && !row.duplicate);

    let importedCount = 0;
    let skippedByRpc = 0;

    if (readyRows.length > 0) {
      const batchId = crypto.randomUUID();
      const { data, error } = await client.rpc("import_finance_bundle", {
        p_batch_id: batchId,
        p_rows: readyRows,
        p_accounts: plan.newAccounts,
        p_categories: plan.newCategories,
        p_skip_duplicates: true,
      });
      if (error) {
        throw new Error(
          error.code === "PGRST202"
            ? "Falta aplicar la migración de importación de cuentas y categorías."
            : "No se pudo importar automáticamente. Revisá el archivo y volvé a intentar.",
        );
      }
      importedCount = (data as { count: number }).count;
      skippedByRpc = Math.max(0, readyRows.length - importedCount);
      for (const route of ["/dashboard", "/dashboard/accounts", "/dashboard/transactions", "/dashboard/settings", "/dashboard/alerts"]) {
        revalidatePath(route);
      }
    }

    const skippedDuplicates = opDuplicates.length + skippedByRpc;
    const pendingAlertsCount = readyRows.filter(
      row => !row.account.trim() || (row.kind === "transfer" && !row.destination.trim()),
    ).length;

    const message = importedCount > 0
      ? `${importedCount} ${importedCount === 1 ? "movimiento importado" : "movimientos importados"} automáticamente.`
      : skippedDuplicates > 0
        ? `No había movimientos nuevos (${skippedDuplicates} ${skippedDuplicates === 1 ? "duplicado omitido" : "duplicados omitidos"} automáticamente).`
        : "No se encontraron movimientos válidos para importar.";

    return {
      status: "success",
      message,
      fileName: file.name,
      detectedOwner,
      newAccounts: plan.newAccounts,
      newCategories: plan.newCategories,
      rows: translated.rows,
      totalRows: translated.rows.length,
      invalidRows: invalidRows.length,
      skippedAccountRows: preview.skippedAccountRows,
      importedCount,
      skippedDuplicates,
      translatedTransfers: translated.translatedCount,
      mergedPairs: translated.mergedCount,
      pendingAlertsCount,
      sheets: preview.sheets,
      format: preview.format,
      batchId: crypto.randomUUID(),
      accounts: allAccounts.map(account => ({
        id: account.id,
        name: account.name,
        currency: account.currency_code,
      })),
      categories: [...categories, ...plan.newCategories],
    };
  } catch (error) {
    return {
      status: "error",
      message: error instanceof Error ? error.message : "No pudimos importar el archivo.",
      ...emptyPreview,
    };
  }
}

export async function previewCsvAction(_previous: CsvPreviewState, form: FormData): Promise<CsvPreviewState> {
  const { userId } = await auth.protect();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0 || file.size > 2_000_000) {
    return { status: "error", message: "Elegí un CSV, XLSX o XLS de hasta 2 MB.", ...emptyPreview };
  }
  try {
    const [preview, clerkUser] = await Promise.all([
      readFinanceFile(file.name, new Uint8Array(await file.arrayBuffer())),
      currentUser().catch(() => null),
    ]);
    const clerkOwner = clerkUser?.fullName ?? [clerkUser?.firstName, clerkUser?.lastName].filter(Boolean).join(" ");
    const detectedOwner = inferOwnerFromRows(preview.rows) || clerkOwner;
    const client = createServerSupabaseClient();
    const { accounts, categories } = await readImportContext(client, userId);

    // 1) Translate own transfers & mirror legs and convert columns into the exact 14-column Obsidian template format.
    const seenRefs = new Set<string>();
    const accountRefs: { id: string; name: string; currency_code: string }[] = [];
    for (const item of [
      ...accounts.map(a => ({ name: a.name, currency_code: a.currency_code })),
      ...(preview.seededAccounts ?? []).map(a => ({ name: a.name, currency_code: a.currency_code })),
      ...preview.rows
        .filter(r => r.account.trim() && (r.currency === "ARS" || r.currency === "USD"))
        .map(r => ({ name: r.account.trim(), currency_code: r.currency })),
    ]) {
      const key = `${item.name.toLowerCase()}::${item.currency_code}`;
      if (seenRefs.has(key)) continue;
      seenRefs.add(key);
      accountRefs.push({ id: item.name, name: item.name, currency_code: item.currency_code });
    }
    const translated = translateOwnTransfers(preview.rows, detectedOwner, accountRefs);
    const normalizedCsv = buildObsidianTemplateCsv(translated.rows, {
      accounts: preview.seededAccounts ?? [],
    });
    const normalizedPreview = previewFinanceCsv(normalizedCsv);
    const normalizedRows = normalizedPreview.rows.map((row, index) => ({
      ...row,
      sheet: translated.rows[index]?.sheet,
      duplicate: Boolean(translated.rows[index]?.duplicate),
      issues: [...new Set([...(translated.rows[index]?.issues ?? []), ...row.issues])],
    }));

    // 2) Plan accounts/categories and resolve ownership + duplicates against Supabase.
    const plan = planImport(
      normalizedRows,
      accounts,
      categories,
      normalizedPreview.seededAccounts ?? preview.seededAccounts,
      preview.seededCategories,
    );
    const resolved = plan.resolved;
    resolved.forEach(({ row }, index) => {
      row.issues = [...new Set([...normalizedRows[index].issues, ...row.issues])];
    });

    const allAccounts = [...accounts, ...plan.newAccounts];
    const allCategories = [...categories, ...plan.newCategories];
    const marked = await markImportDuplicates(client, userId, resolved);
    const rows = marked.map((row, index) => ({
      ...row,
      duplicate: Boolean(row.duplicate || normalizedRows[index]?.duplicate),
    }));

    return {
      status: "ready",
      message: "Archivo convertido al formato de Obsidian y listo para importar.",
      fileName: file.name,
      detectedOwner,
      newAccounts: plan.newAccounts,
      newCategories: plan.newCategories,
      rows,
      totalRows: rows.length,
      invalidRows: rows.filter(row => row.issues.length).length,
      skippedAccountRows: normalizedPreview.skippedAccountRows,
      translatedTransfers: translated.translatedCount,
      mergedPairs: translated.mergedCount,
      sheets: preview.sheets,
      format: preview.format,
      batchId: crypto.randomUUID(),
      accounts: allAccounts.map(account => ({
        id: account.id,
        name: account.name,
        currency: account.currency_code,
      })),
      categories: allCategories,
    };
  } catch (error) {
    return {
      status: "error",
      message: error instanceof Error ? error.message : "No pudimos revisar el archivo.",
      ...emptyPreview,
    };
  }
}

function parseOptionalJsonList(form: FormData, name: string): unknown[] {
  const value = form.get(name);
  if (value === null || value === "") return [];
  if (typeof value !== "string" || value.length > 500000) throw new Error("Propuesta inválida.");
  const list: unknown = JSON.parse(value);
  if (!Array.isArray(list) || list.length > 2000) throw new Error("Propuesta inválida.");
  return list;
}

export type ImportResult = { status: "idle" | "success" | "error"; message: string };
export async function confirmImportAction(_previous: ImportResult, form: FormData): Promise<ImportResult> {
  const { userId } = await auth.protect();
  if (form.get("confirmed") !== "yes") {
    return { status: "error", message: "Confirmá que revisaste las filas antes de guardar." };
  }
  try {
    const raw = form.get("rows");
    const batch = form.get("batch_id");
    if (typeof raw !== "string" || raw.length > 2000000 || typeof batch !== "string") {
      throw new Error("Lote inválido.");
    }
    const input: unknown = JSON.parse(raw);
    if (!Array.isArray(input) || input.length === 0 || input.length > 1000) {
      throw new Error("Seleccioná entre 1 y 1000 movimientos.");
    }
    const fields = ["date", "kind", "account", "destination", "category", "currency", "amount", "description"] as const;
    const rows: CsvPreviewRow[] = input.map((item, index) => {
      if (!item || typeof item !== "object" || fields.some(field => typeof item[field] !== "string" || item[field].length > 8192)) {
        throw new Error("Fila inválida.");
      }
      return {
        line: index + 1,
        date: item.date,
        kind: item.kind,
        account: item.account,
        destination: item.destination,
        category: item.category,
        currency: item.currency,
        amount: item.amount,
        description: item.description,
        issues: [],
      };
    });

    const client = createServerSupabaseClient();
    const context = await readImportContext(client, userId);
    const automated = form.get("automatic") === "yes";
    const newAccounts = parseOptionalJsonList(form, "new_accounts") as ImportAccount[];
    const newCategories = parseOptionalJsonList(form, "new_categories") as ImportCategory[];

    if (!automated) {
      const resolved = resolveImportRows(
        rows,
        [...context.accounts, ...newAccounts],
        [...context.categories, ...newCategories],
      );
      const invalid = resolved.find(item => item.row.issues.length);
      if (invalid) {
        return {
          status: "error",
          message: `Fila seleccionada ${invalid.row.line}: ${invalid.row.issues.join(" ")}`,
        };
      }
    }

    const skipDuplicates = automated
      ? form.get("skip_duplicates") === "yes"
      : form.get("allow_duplicates") !== "yes";

    // Validate the full untrusted proposal in the RPC under the user's RLS (both Proposal and Review).
    const { data, error } = await client.rpc("import_finance_bundle", {
      p_batch_id: batch,
      p_rows: rows,
      p_accounts: newAccounts,
      p_categories: newCategories,
      p_skip_duplicates: skipDuplicates,
    });
    if (error) {
      throw new Error(
        error.code === "PGRST202"
          ? "Falta aplicar la migración de importación de cuentas y categorías."
          : "No se pudo importar. Revisá las referencias y volvé a intentar.",
      );
    }

    for (const route of ["/dashboard", "/dashboard/accounts", "/dashboard/transactions", "/dashboard/settings", "/dashboard/alerts"]) {
      revalidatePath(route);
    }
    const result = data as { count: number; already_saved?: boolean };
    return {
      status: "success",
      message: result.already_saved
        ? `Este lote de ${result.count} movimientos ya estaba guardado. No se duplicó.`
        : `${result.count} movimientos importados.`,
    };
  } catch (error) {
    return {
      status: "error",
      message: error instanceof Error ? error.message : "No pudimos importar. Revisá el lote antes de reintentar.",
    };
  }
}

export async function createImportAccount(form: FormData) {
  const { userId } = await auth.protect();
  form.set("opening_balance", "0");
  const parsed = parseAccountInput(form);
  if (!parsed.value) return { error: parsed.error };
  const { data, error } = await createServerSupabaseClient().from("accounts")
    .insert({ ...parsed.value, user_id: userId }).select("id").single();
  if (error || !data) {
    return { error: error?.code === "23505" ? "Ya existe esa cuenta. Elegila en la lista." : "No se pudo crear la cuenta." };
  }
  revalidatePath("/dashboard/accounts");
  revalidatePath("/dashboard");
  return { account: { id: String(data.id), name: parsed.value.name, currency: parsed.value.currency_code } };
}
