import { readFinanceFile } from "./finance-file.ts";
import { inferOwnerFromRows, type OwnAccountRef } from "./import-owner.ts";
import { translateOwnTransfers } from "./transfer-translator.ts";
import {
  buildObsidianTemplateCsv,
  obsidianTemplateFilename,
  type TemplateAccountRow,
} from "./template-csv-builder.ts";

export { buildObsidianTemplateCsv, obsidianTemplateFilename };

export async function convertFinanceFileToTemplateCsv(
  fileName: string,
  bytes: Uint8Array,
  clerkOwnerName = "",
): Promise<{
  csv: string;
  filename: string;
  owner: string;
  movementCount: number;
  translatedCount: number;
  mergedCount: number;
  accountCount: number;
}> {
  const parsed = await readFinanceFile(fileName, bytes);
  const inferredOwner = inferOwnerFromRows(parsed.rows);
  const owner = inferredOwner || clerkOwnerName.trim();

  const seededAccounts: TemplateAccountRow[] = parsed.seededAccounts ?? [];
  const accountRefs: OwnAccountRef[] = [];
  const seenRefs = new Set<string>();

  for (const account of seededAccounts) {
    const key = `${account.name.trim().toLowerCase()}::${account.currency_code}`;
    if (seenRefs.has(key)) continue;
    seenRefs.add(key);
    accountRefs.push({
      id: account.name.trim(),
      name: account.name.trim(),
      currency_code: account.currency_code,
    });
  }
  for (const row of parsed.rows) {
    const name = row.account.trim();
    if (!name || (row.currency !== "ARS" && row.currency !== "USD")) continue;
    const key = `${name.toLowerCase()}::${row.currency}`;
    if (seenRefs.has(key)) continue;
    seenRefs.add(key);
    accountRefs.push({ id: name, name, currency_code: row.currency });
  }

  const translated = translateOwnTransfers(parsed.rows, owner, accountRefs);
  const csv = buildObsidianTemplateCsv(translated.rows, { accounts: seededAccounts });

  return {
    csv,
    filename: obsidianTemplateFilename(fileName),
    owner,
    movementCount: translated.rows.length,
    translatedCount: translated.translatedCount,
    mergedCount: translated.mergedCount,
    accountCount: seededAccounts.length,
  };
}
