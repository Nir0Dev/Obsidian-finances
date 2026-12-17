import { readFinanceFile } from "./finance-file.ts";
import { classifyImportRows } from "./bank-concept-classifier.ts";
import {
  buildObsidianTemplateCsv,
  obsidianTemplateFilename,
  type TemplateAccountRow,
} from "./template-csv-builder.ts";
import {
  buildFinanceWorkbook,
  obsidianWorkbookFilename,
  type WorkbookCategoryRow,
} from "./workbook-builder.ts";

export { buildObsidianTemplateCsv, obsidianTemplateFilename, obsidianWorkbookFilename };

export async function convertFinanceFileToTemplateCsv(
  fileName: string,
  bytes: Uint8Array,
): Promise<{
  csv: string;
  filename: string;
  movementCount: number;
  accountCount: number;
}> {
  const parsed = await readFinanceFile(fileName, bytes);
  const seededAccounts: TemplateAccountRow[] = parsed.seededAccounts ?? [];
  const classified = classifyImportRows(parsed.rows);
  const csv = buildObsidianTemplateCsv(classified, { accounts: seededAccounts });

  return {
    csv,
    filename: obsidianTemplateFilename(fileName),
    movementCount: classified.length,
    accountCount: seededAccounts.length,
  };
}

export async function convertFinanceFileToWorkbook(
  fileName: string,
  bytes: Uint8Array,
): Promise<{
  workbook: Uint8Array;
  filename: string;
  movementCount: number;
  accountCount: number;
  categoryCount: number;
}> {
  const parsed = await readFinanceFile(fileName, bytes);
  const classified = classifyImportRows(parsed.rows);

  const accountsMap = new Map<string, TemplateAccountRow>();
  for (const acct of parsed.seededAccounts ?? []) {
    accountsMap.set(`${acct.name.toLowerCase()}::${acct.currency_code}`, acct);
  }
  for (const row of classified) {
    const name = row.account.trim();
    if (!name || (row.currency !== "ARS" && row.currency !== "USD")) continue;
    const key = `${name.toLowerCase()}::${row.currency}`;
    if (!accountsMap.has(key)) {
      accountsMap.set(key, {
        name,
        kind: "other",
        currency_code: row.currency,
        opening_balance: "0.00",
      });
    }
  }

  const categoriesMap = new Map<string, WorkbookCategoryRow>();
  for (const cat of parsed.seededCategories ?? []) {
    categoriesMap.set(`${cat.kind}::${cat.name.toLowerCase()}`, {
      name: cat.name,
      kind: cat.kind,
      icon: cat.icon,
      icon_color: cat.icon_color,
    });
  }
  for (const row of classified) {
    if (row.kind !== "income" && row.kind !== "expense") continue;
    const name = row.category.trim();
    if (!name) continue;
    const key = `${row.kind}::${name.toLowerCase()}`;
    if (!categoriesMap.has(key)) {
      categoriesMap.set(key, {
        name,
        kind: row.kind,
        icon: null,
        icon_color: null,
      });
    }
  }

  const accounts = [...accountsMap.values()];
  const categories = [...categoriesMap.values()];

  const workbook = buildFinanceWorkbook({
    categories,
    accounts,
    movements: classified.map(row => ({
      date: row.date,
      kind: row.kind,
      category: row.category,
      amount: row.amount,
      currency: row.currency,
      account: row.account,
      description: row.description,
    })),
  });

  return {
    workbook,
    filename: obsidianWorkbookFilename(fileName),
    movementCount: classified.length,
    accountCount: accounts.length,
    categoryCount: categories.length,
  };
}
