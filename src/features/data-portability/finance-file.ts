import { fork, type ChildProcess } from "node:child_process";
import path from "node:path";
import { previewFinanceCsv, type CsvPreviewRow } from "./finance-csv-import.ts";

export async function readFinanceFile(name: string, bytes: Uint8Array): Promise<{ rows: CsvPreviewRow[]; skippedAccountRows: number; format: string; sheets?: { name: string; rows: number; imported: boolean }[] }> {
  if (bytes.byteLength === 0 || bytes.byteLength > 2000000) throw new Error("Elegí un archivo de hasta 2 MB.");
  const format = name.toLowerCase().split(".").at(-1);
  if (format === "csv") return { ...previewFinanceCsv(new TextDecoder("utf-8", { fatal: true }).decode(bytes)), format };
  if (!["xlsx", "xls"].includes(format ?? "")) throw new Error("Usá CSV, XLSX o XLS.");
  const result = await new Promise<{ sheets: { name: string; table: string[][] }[] }>((resolve, reject) => {
    const worker = Reflect.apply(fork, undefined, [path.join(process.cwd(), "src/features/data-portability/finance-file-parser.mjs"), [], {
      serialization: "advanced", execArgv: ["--max-old-space-size=192"],
      stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true,
    }]) as ChildProcess;
    worker.send({ bytes, format });
    const timer = setTimeout(() => { worker.kill(); reject(new Error("El archivo superó el tiempo de lectura. Reducí su tamaño.")); }, 15000);
    worker.once("message", (result: { error?: string; sheets: { name: string; table: string[][] }[] }) => {
      clearTimeout(timer); worker.kill();
      if (result.error) reject(new Error(result.error)); else resolve(result);
    });
    worker.once("error", () => { clearTimeout(timer); reject(new Error("No pudimos leer el archivo de forma segura.")); });
    worker.once("exit", code => { clearTimeout(timer); reject(new Error(`Se detuvo la lectura del archivo (${code ?? "límite"}).`)); });
  });
  const rows: CsvPreviewRow[] = [];
  const sheets: { name: string; rows: number; imported: boolean }[] = [];
  let skippedAccountRows = 0;
  let count = 0;
  for (const { name, table } of result.sheets) {
    if (!table.length) { sheets.push({ name, rows: 0, imported: false }); continue; }
    count += table.length - 1;
    if (count > 1000) throw new Error("El Excel supera el límite de 1000 filas entre todas sus hojas.");
    const csv = table.map(row => row.map(cell => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const preview = previewFinanceCsv(csv);
    rows.push(...preview.rows.map(row => ({ ...row, sheet: name })));
    skippedAccountRows += preview.skippedAccountRows;
    sheets.push({ name, rows: preview.rows.length, imported: true });
  }
  if (!sheets.some(sheet => sheet.imported)) throw new Error("Ninguna hoja tiene las columnas de la plantilla o de movimientos de Sandía.");
  return { rows, skippedAccountRows, sheets, format: format! };
}
