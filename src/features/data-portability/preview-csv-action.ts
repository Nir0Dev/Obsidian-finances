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
import {
  normalizeSignedDecimal,
  previewFinanceCsv,
  type CsvPreviewRow,
  type CsvPreviewState,
} from "@/features/data-portability/finance-csv-import";
import { isIconChoice, isIconColor } from "@/features/settings/appearance";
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

    // 1) Classify bank concepts (Sueldo, Deudas, Inversiones, Transporte, mislabelled incomes) and normalize.
    const classified = classifyImportRows(preview.rows);
    let normalizedRows: CsvPreviewRow[] = [];
    let skippedAccountRows = preview.skippedAccountRows;
    let seededAccounts = preview.seededAccounts;

    if (classified.length > 0) {
      const normalizedCsv = buildObsidianTemplateCsv(classified, {
        accounts: preview.seededAccounts ?? [],
      });
      const normalizedPreview = previewFinanceCsv(normalizedCsv);
      skippedAccountRows = normalizedPreview.skippedAccountRows;
      seededAccounts = normalizedPreview.seededAccounts ?? preview.seededAccounts;
      normalizedRows = normalizedPreview.rows.map((row, index) => ({
        ...row,
        sheet: classified[index]?.sheet,
        duplicate: Boolean(classified[index]?.duplicate),
        suspectedIncome: classified[index]?.suspectedIncome,
        suspectedIncomeReason: classified[index]?.suspectedIncomeReason,
        issues: [...new Set([...(classified[index]?.issues ?? []), ...row.issues])],
      }));
    }

    // 2) Plan accounts/categories and resolve ownership + duplicates against Supabase.
    const plan = planImport(
      normalizedRows,
      accounts,
      categories,
      seededAccounts,
      preview.seededCategories,
    );
    const resolved = plan.resolved;
    resolved.forEach(({ row }, index) => {
      row.issues = [...new Set([...normalizedRows[index].issues, ...row.issues])];
    });

    const allAccounts = [...accounts, ...plan.newAccounts];
    const allCategories = [...categories, ...plan.newCategories];
    const marked = resolved.length > 0 ? await markImportDuplicates(client, userId, resolved) : [];
    const rows = marked.map((row, index) => ({
      ...row,
      duplicate: Boolean(row.duplicate || normalizedRows[index]?.duplicate),
      suspectedIncome: normalizedRows[index]?.suspectedIncome,
      suspectedIncomeReason: normalizedRows[index]?.suspectedIncomeReason,
    }));

    return {
      status: "ready",
      message: "Archivo analizado y listo para revisar e importar.",
      fileName: file.name,
      newAccounts: plan.newAccounts,
      newCategories: plan.newCategories,
      rows,
      totalRows: rows.length,
      invalidRows: rows.filter(row => row.issues.length).length,
      skippedAccountRows,
      sheets: preview.sheets,
      format: preview.format,
      batchId: crypto.randomUUID(),
      accounts: allAccounts.map(account => ({
        id: account.id,
        name: account.name,
        currency: account.currency_code,
        kind: account.kind,
        opening_balance: account.opening_balance,
        icon: "icon" in account && typeof account.icon === "string" ? account.icon : null,
        icon_color: "icon_color" in account && typeof account.icon_color === "string" ? account.icon_color : null,
      })),
      categories: allCategories.map(category => ({
        id: category.id,
        name: category.name,
        kind: category.kind,
        icon: category.icon ?? null,
        icon_color: category.icon_color ?? null,
      })),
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

function normalizeName(value: string): string {
  return value.trim().toLocaleLowerCase("es-AR");
}

export type ImportResult = { status: "idle" | "success" | "error"; message: string };
export async function confirmImportAction(_previous: ImportResult, form: FormData): Promise<ImportResult> {
  const { userId } = await auth.protect();
  if (form.get("confirmed") !== "yes") {
    return { status: "error", message: "Confirmá que revisaste los datos antes de guardar." };
  }
  try {
    const raw = form.get("rows");
    const batch = form.get("batch_id");
    if (typeof raw !== "string" || raw.length > 2000000 || typeof batch !== "string") {
      throw new Error("Lote inválido.");
    }
    const input: unknown = JSON.parse(raw);
    if (!Array.isArray(input) || input.length > 1000) {
      throw new Error("Seleccioná hasta 1000 movimientos.");
    }

    const client = createServerSupabaseClient();
    const context = await readImportContext(client, userId);
    const automated = form.get("automatic") === "yes";
    const newAccounts = parseOptionalJsonList(form, "new_accounts") as ImportAccount[];
    const newCategories = parseOptionalJsonList(form, "new_categories") as ImportCategory[];

    if (input.length === 0) {
      if (newAccounts.length === 0 && newCategories.length === 0) {
        throw new Error("No hay movimientos, cuentas ni categorías nuevas para importar.");
      }

      let createdAccounts = 0;
      for (const account of newAccounts) {
        const name = String(account.name ?? "").trim();
        const kind = ["cash", "bank", "wallet", "other"].includes(String(account.kind ?? ""))
          ? String(account.kind)
          : "other";
        const currency = account.currency_code === "USD" ? "USD" : account.currency_code === "ARS" ? "ARS" : null;
        const opening = normalizeSignedDecimal(String(account.opening_balance ?? "0.00"));
        if (!name || name.length > 120 || !currency || opening === null) {
          throw new Error("Revisá los datos de las cuentas nuevas antes de importar.");
        }
        const exists = context.accounts.some(
          existing => existing.currency_code === currency && normalizeName(existing.name) === normalizeName(name),
        );
        if (exists) continue;
        const { error } = await client.from("accounts").insert({
          user_id: userId,
          name,
          kind,
          currency_code: currency,
          opening_balance: opening,
        });
        if (error && error.code !== "23505") {
          throw new Error("No se pudieron guardar las cuentas nuevas.");
        }
        if (!error) createdAccounts++;
      }

      let createdCategories = 0;
      for (const category of newCategories) {
        const name = String(category.name ?? "").trim();
        const kind = category.kind === "income" || category.kind === "expense" ? category.kind : null;
        if (!name || name.length > 120 || !kind) {
          throw new Error("Revisá los datos de las categorías nuevas antes de importar.");
        }
        const exists = context.categories.some(
          existing => existing.kind === kind && normalizeName(existing.name) === normalizeName(name),
        );
        if (exists) continue;
        const icon = isIconChoice(category.icon) ? category.icon : null;
        const icon_color = isIconColor(category.icon_color) ? category.icon_color : null;
        const { error } = await client.from("categories").insert({
          user_id: userId,
          name,
          kind,
          icon,
          icon_color,
        });
        if (error && error.code !== "23505") {
          throw new Error("No se pudieron guardar las categorías nuevas.");
        }
        if (!error) createdCategories++;
      }

      for (const route of ["/dashboard", "/dashboard/accounts", "/dashboard/categories", "/dashboard/settings"]) {
        revalidatePath(route);
      }
      return {
        status: "success",
        message: `Importación completada: ${createdAccounts} cuentas y ${createdCategories} categorías nuevas.`,
      };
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

    for (const route of ["/dashboard", "/dashboard/accounts", "/dashboard/categories", "/dashboard/transactions", "/dashboard/settings", "/dashboard/alerts"]) {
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
