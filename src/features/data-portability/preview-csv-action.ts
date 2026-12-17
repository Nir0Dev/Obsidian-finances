"use server";

import { parseAccountInput } from "@/features/accounts/accounts";
import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { readFinanceFile } from "@/features/data-portability/finance-file";
import { classifyImportRows } from "@/features/data-portability/bank-concept-classifier";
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

export async function previewCsvAction(_previous: CsvPreviewState, form: FormData): Promise<CsvPreviewState> {
  const { userId } = await auth.protect();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0 || file.size > 2_000_000) {
    return { status: "error", message: "Elegí un PDF, CSV, XLSX o XLS de hasta 2 MB.", ...emptyPreview };
  }
  try {
    const preview = await readFinanceFile(file.name, new Uint8Array(await file.arrayBuffer()));
    const client = createServerSupabaseClient();
    const { accounts, categories } = await readImportContext(client, userId);

    // 1) Classify bank concepts (Sueldo, Deudas, Inversiones, Transporte, etc.) and normalize into 14-column Obsidian CSV.
    const classified = classifyImportRows(preview.rows);
    const normalizedCsv = buildObsidianTemplateCsv(classified, {
      accounts: preview.seededAccounts ?? [],
    });
    const normalizedPreview = previewFinanceCsv(normalizedCsv);
    const normalizedRows = normalizedPreview.rows.map((row, index) => ({
      ...row,
      sheet: classified[index]?.sheet,
      duplicate: Boolean(classified[index]?.duplicate),
      issues: [...new Set([...(classified[index]?.issues ?? []), ...row.issues])],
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
      newAccounts: plan.newAccounts,
      newCategories: plan.newCategories,
      rows,
      totalRows: rows.length,
      invalidRows: rows.filter(row => row.issues.length).length,
      skippedAccountRows: normalizedPreview.skippedAccountRows,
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
