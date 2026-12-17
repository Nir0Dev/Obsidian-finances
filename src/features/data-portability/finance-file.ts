import { fork, type ChildProcess } from "node:child_process";
import path from "node:path";
import {
  parseSandiaAccountsTable,
  parseSandiaCategoriesTable,
  previewFinanceCsv,
  type CsvPreviewRow,
  type SeededImportAccount,
  type SeededImportCategory,
} from "./finance-csv-import.ts";

type ParsedSheet = {
  name: string;
  kind: "obsidian" | "sandia_movements" | "sandia_accounts" | "sandia_categories" | null;
  table: string[][];
};

export type SheetSummary = {
  name: string;
  rows: number;
  imported: boolean;
  kind?: "movements" | "accounts" | "categories";
};

export async function readFinanceFile(name: string, bytes: Uint8Array): Promise<{
  rows: CsvPreviewRow[];
  skippedAccountRows: number;
  format: string;
  sheets?: SheetSummary[];
  seededAccounts?: SeededImportAccount[];
  seededCategories?: SeededImportCategory[];
}> {
  if (bytes.byteLength === 0 || bytes.byteLength > 2000000) throw new Error("Elegí un archivo de hasta 2 MB.");
  const format = name.toLowerCase().split(".").at(-1);
  if (format === "csv") return { ...previewFinanceCsv(new TextDecoder("utf-8", { fatal: true }).decode(bytes)), format };
  if (!["xlsx", "xls", "pdf"].includes(format ?? "")) throw new Error("Usá PDF, CSV, XLSX o XLS.");
  const result = await new Promise<{ sheets: ParsedSheet[] }>((resolve, reject) => {
    const worker = Reflect.apply(fork, undefined, [path.join(process.cwd(), "src/features/data-portability/finance-file-parser.mjs"), [], {
      serialization: "advanced", execArgv: ["--max-old-space-size=192"],
      stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true,
    }]) as ChildProcess;
    worker.send({ bytes, format });
    const timer = setTimeout(() => { worker.kill(); reject(new Error("El archivo superó el tiempo de lectura. Reducí su tamaño.")); }, 15000);
    worker.once("message", (result: { error?: string; sheets: ParsedSheet[] }) => {
      clearTimeout(timer); worker.kill();
      if (result.error) reject(new Error(result.error)); else resolve(result);
    });
    worker.once("error", () => { clearTimeout(timer); reject(new Error("No pudimos leer el archivo de forma segura.")); });
    worker.once("exit", code => { clearTimeout(timer); reject(new Error(`Se detuvo la lectura del archivo (${code ?? "límite"}).`)); });
  });
  const rows: CsvPreviewRow[] = [];
  const sheets: SheetSummary[] = [];
  const seededAccounts: SeededImportAccount[] = [];
  const seededCategories: SeededImportCategory[] = [];
  let skippedAccountRows = 0;
  let count = 0;
  for (const { name, kind, table } of result.sheets) {
    if (!table.length || !kind) {
      sheets.push({ name, rows: 0, imported: false });
      continue;
    }
    if (kind === "sandia_accounts") {
      const parsed = parseSandiaAccountsTable(table);
      seededAccounts.push(...parsed);
      sheets.push({ name, rows: parsed.length, imported: true, kind: "accounts" });
      continue;
    }
    if (kind === "sandia_categories") {
      const parsed = parseSandiaCategoriesTable(table);
      seededCategories.push(...parsed);
      sheets.push({ name, rows: parsed.length, imported: true, kind: "categories" });
      continue;
    }
    count += table.length - 1;
    if (count > 1000) throw new Error("El Excel supera el límite de 1000 filas entre todas sus hojas.");
    const csv = table.map(row => row.map(cell => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const preview = previewFinanceCsv(csv);
    rows.push(...preview.rows.map(row => ({ ...row, sheet: name })));
    if (preview.seededAccounts?.length) seededAccounts.push(...preview.seededAccounts);
    skippedAccountRows += preview.skippedAccountRows;
    sheets.push({ name, rows: preview.rows.length, imported: true, kind: "movements" });
  }
  if (!sheets.some(sheet => sheet.imported && sheet.kind === "movements")) {
    throw new Error("Ninguna hoja tiene las columnas de la plantilla o de movimientos de Sandía.");
  }
  return {
    rows,
    skippedAccountRows,
    sheets,
    format: format!,
    ...(seededAccounts.length ? { seededAccounts } : {}),
    ...(seededCategories.length ? { seededCategories } : {}),
  };
}
