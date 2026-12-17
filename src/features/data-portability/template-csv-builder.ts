import { parsePositiveAmount } from "../../lib/money.ts";
import { createFinanceCsv } from "./data-portability-csv.ts";
import type { CsvPreviewRow, SeededImportAccount } from "./finance-csv-import.ts";

export type TemplateAccountRow = Pick<SeededImportAccount, "name" | "kind" | "currency_code" | "opening_balance">;

export type BuildTemplateOptions = {
  accounts?: readonly TemplateAccountRow[];
  accountNamesById?: ReadonlyMap<string, string>;
  categoryNamesById?: ReadonlyMap<string, string>;
};

export function obsidianTemplateFilename(sourceFileName: string): string {
  const withoutExt = sourceFileName.replace(/\.[^.]+$/, "").trim();
  const safeBase = withoutExt
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `${safeBase || "obsidian-finances"}-plantilla-obsidian.csv`;
}

export function buildObsidianTemplateCsv(
  rows: readonly CsvPreviewRow[],
  options: BuildTemplateOptions = {},
): string {
  const { accounts = [], accountNamesById, categoryNamesById } = options;
  const csvRows: string[][] = [];

  const seenAccounts = new Set<string>();
  for (const account of accounts) {
    const name = account.name.trim();
    const currency = account.currency_code;
    if (!name || (currency !== "ARS" && currency !== "USD")) continue;
    const key = `${name.toLowerCase()}::${currency}`;
    if (seenAccounts.has(key)) continue;
    seenAccounts.add(key);

    csvRows.push([
      "cuenta",
      "",
      "",
      "",
      name,
      account.kind || "other",
      "",
      "",
      "",
      "",
      currency,
      "",
      account.opening_balance || "0.00",
      "",
    ]);
  }

  for (const row of rows) {
    const sourceName = (accountNamesById?.get(row.account) ?? row.account).trim();
    const destinationName =
      row.kind === "transfer"
        ? (accountNamesById?.get(row.destination) ?? row.destination).trim()
        : "";
    const categoryName =
      row.kind === "transfer"
        ? ""
        : (categoryNamesById?.get(row.category) ?? row.category).trim();
    const amount = parsePositiveAmount(row.amount) ?? row.amount.trim();

    csvRows.push([
      "movimiento",
      row.date.trim(),
      row.kind.trim(),
      "",
      sourceName,
      "",
      "",
      destinationName,
      "",
      categoryName,
      row.currency.trim(),
      amount,
      "",
      row.description.trim().slice(0, 240),
    ]);
  }

  return createFinanceCsv(csvRows);
}
