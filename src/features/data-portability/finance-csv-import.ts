import { parse } from "csv-parse/sync";
import { FINANCE_CSV_COLUMNS } from "./data-portability-csv.ts";
import { parsePositiveAmount } from "../../lib/money.ts";

export type CsvPreviewRow = {
  line: number;
  sheet?: string;
  date: string;
  kind: string;
  account: string;
  destination: string;
  category: string;
  currency: string;
  amount: string;
  description: string;
  issues: string[];
  duplicate?: boolean;
};

function restoreProtectedText(value: string): string {
  if (value.startsWith("''")) return value.slice(1);

  if (
    /^'[=+@\t\r]/.test(value) ||
    (value.startsWith("'-") &&
      !/^-?\d+(?:\.\d{1,2})?$/.test(value.slice(1)))
  ) {
    return value.slice(1);
  }

  return value;
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const date = new Date(`${value}T12:00:00Z`);
  return (
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

export function previewFinanceCsv(source: string): {
  rows: CsvPreviewRow[];
  skippedAccountRows: number;
} {
  const records = parse(source, {
    bom: true,
    delimiter: source.replace(/^\uFEFF/, "").startsWith("registro;") ? ";" : ",",
    skip_empty_lines: true,
    relax_column_count: true,
    max_record_size: 8192,
  }) as string[][];

  const header = records[0];
  const sandia = header?.join("\u0000") ===
    ["Fecha", "Tipo", "Categoría", "Monto", "Moneda", "Cuenta", "Tarjeta", "Cuotas", "Descripción"].join("\u0000");
  if (
    !sandia && (!header ||
    header.length !== FINANCE_CSV_COLUMNS.length ||
    header.some((column, index) => column !== FINANCE_CSV_COLUMNS[index]))
  ) {
    throw new Error("El encabezado no coincide con la plantilla de Obsidian.");
  }

  if (records.length - 1 > 1000) {
    throw new Error("El archivo supera el límite de 1000 filas.");
  }

  const rows: CsvPreviewRow[] = [];
  let skippedAccountRows = 0;

  for (const [index, raw] of records.slice(1).entries()) {
    if (!sandia && raw[0] === "cuenta") {
      skippedAccountRows++;
      continue;
    }

    const [day, type, group, amountText, unit, sourceAccount, card, payments, note] = raw;
    const cells = sandia ? [
      "movimiento", day, type === "Ingreso" ? "income" : type === "Egreso" ? "expense" : "",
      "", sourceAccount, "", "", "", "", group, unit, amountText, "",
      [note, card && `Tarjeta: ${card}`, payments && `Cuotas: ${payments}`].filter(Boolean).join(" · "),
    ] : raw.map(restoreProtectedText);
    const [
      recordType,
      date,
      kind,
      ,
      account,
      ,
      ,
      destination,
      ,
      category,
      currency,
      rawAmount,
      ,
      description,
    ] = cells;

    const issues: string[] = [];
    const amount = parsePositiveAmount(rawAmount);

    if (raw.length !== (sandia ? 9 : FINANCE_CSV_COLUMNS.length)) {
      issues.push("Cantidad incorrecta de columnas.");
    }
    if (recordType !== "movimiento") {
      issues.push("El registro debe ser movimiento.");
    }
    if (!validDate(date ?? "")) issues.push("Fecha inválida.");
    if (!["income", "expense", "transfer"].includes(kind ?? "")) {
      issues.push("Tipo inválido.");
    }
    if (!account?.trim()) issues.push("Falta la cuenta de origen.");
    if (currency !== "ARS" && currency !== "USD") {
      issues.push("La moneda debe ser ARS o USD.");
    }
    if (!amount) issues.push("El importe debe ser positivo.");
    if ((description ?? "").length > 240) {
      issues.push("La descripción supera 240 caracteres.");
    }

    if (kind === "transfer") {
      if (!destination?.trim()) issues.push("Falta la cuenta de destino.");
      if (category?.trim()) issues.push("Una transferencia no lleva categoría.");
    } else if (kind === "income" || kind === "expense") {
      if (!category?.trim()) issues.push("Falta la categoría.");
      if (destination?.trim()) issues.push("Solo una transferencia lleva destino.");
    }

    rows.push({
      line: index + 2,
      date: date ?? "",
      kind: kind ?? "",
      account: account ?? "",
      destination: destination ?? "",
      category: category ?? "",
      currency: currency ?? "",
      amount: amount ?? rawAmount ?? "",
      description: description ?? "",
      issues,
    });
  }

  return { rows, skippedAccountRows };
}

export type CsvPreviewState = {
    status: "idle" | "ready" | "error" | "success";
    message: string;
    rows: CsvPreviewRow[];
    format?: string;
    sheets?: { name: string; rows: number; imported: boolean }[];
    batchId?: string;
    newAccounts?: { id: string; name: string; currency_code: string; kind: string }[];
    newCategories?: { id: string; name: string; kind: string }[];
    accounts?: { id: string; name: string; currency: string }[];
    categories?: { id: string; name: string; kind: string }[];
    totalRows: number;
    invalidRows: number;
    skippedAccountRows: number;
  };
