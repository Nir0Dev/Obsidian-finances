import { readFinanceFile } from "./finance-file.ts";
import { classifyImportRows } from "./bank-concept-classifier.ts";
import {
  buildObsidianTemplateCsv,
  obsidianTemplateFilename,
  type TemplateAccountRow,
} from "./template-csv-builder.ts";

export { buildObsidianTemplateCsv, obsidianTemplateFilename };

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
