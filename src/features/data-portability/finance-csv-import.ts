import { parse } from "csv-parse/sync";
import { FINANCE_CSV_COLUMNS } from "./data-portability-csv.ts";
import { parsePositiveAmount } from "../../lib/money.ts";
import { isIconChoice, isIconColor, type IconChoice } from "../settings/appearance.ts";
import {
  CARD_FIELDS,
  CARD_SHEET_COLUMNS,
  decodeCardCell,
  looksLikeCreditCard,
  normalizeImportCard,
  type ImportCard,
} from "./import-card.ts";

export const ICON_ALIASES: Record<string, IconChoice> = {
  utensils: "food",
  "utensils-crossed": "food",
  "fork-knife": "food",
  restaurant: "food",
  "graduation-cap": "education",
  school: "education",
  "shopping-cart": "groceries",
  "shopping-basket": "groceries",
  basket: "groceries",
  "heart-pulse": "health",
  heart: "health",
  activity: "health",
  hospital: "health",
  zap: "utilities",
  bolt: "utilities",
  plug: "utilities",
  lightbulb: "utilities",
  repeat: "subscriptions",
  "refresh-cw": "subscriptions",
  "rotate-cw": "subscriptions",
  car: "transport",
  taxi: "transport",
  train: "train-front",
  "line-chart": "investment",
  "chart-line": "investment",
  "bar-chart": "investment",
  "bar-chart-2": "investment",
  "pie-chart": "investment",
  shirt: "clothing",
  tshirt: "clothing",
  briefcase: "salary",
  "badge-dollar-sign": "salary",
  banknote: "cash",
  "dollar-sign": "cash",
  "wallet-cards": "wallet",
  home: "housing",
  house: "housing",
  building: "building-2",
  receipt: "tax",
  "file-text": "tax",
  clapperboard: "entertainment",
  "tv-2": "tv",
  luggage: "travel",
  suitcase: "travel",
  "map-pin": "travel",
  compass: "travel",
  store: "business",
  "building-store": "business",
  "alert-circle": "debt",
  scale: "debt",
  "more-horizontal": "other",
  ellipsis: "other",
  tag: "other",
  folder: "other",
  "help-circle": "other",
  "arrow-down-left": "income",
  "arrow-up-right": "expense",
  "trending-down": "expense",
};

export function resolveImportIcon(raw: string): IconChoice | null {
  const normalized = raw.trim().toLowerCase().replaceAll("_", "-");
  if (!normalized) return null;
  if (isIconChoice(normalized)) return normalized;
  return ICON_ALIASES[normalized] ?? null;
}

export type SeededImportAccount = {
  name: string;
  kind: "cash" | "bank" | "credit" | "investment" | "wallet" | "other";
  currency_code: "ARS" | "USD";
  opening_balance: string;
  card?: ImportCard;
};

export type SeededImportCategory = {
  name: string;
  kind: "income" | "expense";
  icon: string | null;
  icon_color: string | null;
};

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
  suspectedIncome?: boolean;
  suspectedIncomeReason?: string;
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

const SIGNED_AMOUNT = /^-?(?:0|[1-9]\d{0,17})(?:[.,]\d{1,2})?$/;

export function normalizeSignedDecimal(raw: string): string | null {
  const cleaned = raw.trim().replace(/^\$\s*/, "");
  if (!cleaned) return "0.00";
  if (!SIGNED_AMOUNT.test(cleaned)) return null;
  const negative = cleaned.startsWith("-");
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  const [integer, fraction = ""] = unsigned.replace(",", ".").split(".");
  const normalized = `${integer}.${fraction.padEnd(2, "0")}`;
  if (normalized === "0.00") return "0.00";
  return negative ? `-${normalized}` : normalized;
}

function mapSandiaAccountKind(raw: string): SeededImportAccount["kind"] {
  const normalized = raw
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim();
  if (["banco", "bank", "cuenta bancaria", "caja de ahorro", "cuenta corriente"].includes(normalized)) {
    return "bank";
  }
  if (["billetera", "billetera virtual", "wallet", "digital", "fintech"].includes(normalized)) {
    return "wallet";
  }
  if (["efectivo", "cash"].includes(normalized)) {
    return "cash";
  }
  if (["credit", "credito", "tarjeta", "tarjeta de credito", "credit card"].includes(normalized)) {
    return "credit";
  }
  if (["inversion", "inversiones", "investment"].includes(normalized)) {
    return "investment";
  }
  return "other";
}

function parseSandiaCurrencies(raw: string): ("ARS" | "USD")[] {
  const upper = raw.toUpperCase();
  const found: ("ARS" | "USD")[] = [];
  if (/\bARS\b/.test(upper)) found.push("ARS");
  if (/\bUSD\b/.test(upper)) found.push("USD");
  return found;
}

export function parseSandiaAccountsTable(table: string[][]): SeededImportAccount[] {
  const header = (table[0] ?? []).map(cell => String(cell ?? "").trim());
  const cardColumns = CARD_SHEET_COLUMNS.map(column => header.indexOf(column));
  const hasCardColumns = cardColumns.some(index => index >= 0);
  const results: SeededImportAccount[] = [];
  for (const row of table.slice(1)) {
    const name = restoreProtectedText(String(row[0] ?? "")).trim();
    const declared = mapSandiaAccountKind(String(row[1] ?? ""));
    const kind = declared === "other" && !hasCardColumns && looksLikeCreditCard(name) ? "credit" : declared;
    const card = kind === "credit"
      ? normalizeImportCard(
          Object.fromEntries(CARD_FIELDS.map((field, index) => [
            field,
            cardColumns[index] >= 0 ? restoreProtectedText(String(row[cardColumns[index]] ?? "")) : "",
          ])),
          name,
        )
      : undefined;
    const currencies = parseSandiaCurrencies(String(row[2] ?? ""));
    const opening = normalizeSignedDecimal(String(row[3] ?? "")) ?? "0.00";
    if (!name || name.length > 120 || currencies.length === 0) continue;
    for (const currency_code of currencies) {
      results.push({
        name: currencies.length > 1 ? `${name} (${currency_code})` : name,
        kind,
        currency_code,
        opening_balance: currencies.length > 1 ? "0.00" : opening,
        ...(card ? { card } : {}),
      });
    }
  }
  return results;
}

export function parseSandiaCategoriesTable(table: string[][]): SeededImportCategory[] {
  const header = (table[0] ?? []).map((cell) => String(cell ?? "").trim());
  const colorIdx = header.indexOf("Color");
  const iconIdx = header.indexOf("Ícono") !== -1 ? header.indexOf("Ícono") : header.indexOf("Icono");
  const results: SeededImportCategory[] = [];
  for (const row of table.slice(1)) {
    const name = restoreProtectedText(String(row[0] ?? "")).trim();
    const rawKind = String(row[1] ?? "")
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .trim();
    const kind =
      rawKind === "ingreso" || rawKind === "income"
        ? "income"
        : rawKind === "egreso" || rawKind === "gasto" || rawKind === "expense"
          ? "expense"
          : null;
    if (!name || name.length > 120 || !kind) continue;
    const rawColor = colorIdx >= 0 ? String(row[colorIdx] ?? "").trim().toLowerCase() : "";
    const rawIcon = iconIdx >= 0 ? String(row[iconIdx] ?? "").trim().toLowerCase() : "";
    results.push({
      name,
      kind,
      icon: resolveImportIcon(rawIcon),
      icon_color: isIconColor(rawColor) ? rawColor : null,
    });
  }
  return results;
}

function detectCsvDelimiter(source: string): { content: string; delimiter: "," | ";" } {
  const clean = source.replace(/^\uFEFF/, "");
  const directive = clean.match(/^sep=([,;])\r?\n/i);
  if (directive) {
    return {
      content: clean.slice(directive[0].length),
      delimiter: directive[1] as "," | ";",
    };
  }
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  return {
    content: clean,
    delimiter: /^"?(?:registro|fecha)"?;/i.test(firstLine) ? ";" : ",",
  };
}

export function previewFinanceCsv(source: string): {
  rows: CsvPreviewRow[];
  skippedAccountRows: number;
  seededAccounts?: SeededImportAccount[];
} {
  const { content, delimiter } = detectCsvDelimiter(source);
  const records = parse(content, {
    bom: true,
    delimiter,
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
  const seededAccounts: SeededImportAccount[] = [];
  let skippedAccountRows = 0;

  for (const [index, raw] of records.slice(1).entries()) {
    if (!sandia && raw[0] === "cuenta") {
      skippedAccountRows++;
      const restored = raw.map(restoreProtectedText);
      const acctName = (restored[4] ?? "").trim();
      const acctKind = mapSandiaAccountKind(restored[5] ?? "");
      const acctCurrency = restored[10]?.trim().toUpperCase();
      const acctBalance = normalizeSignedDecimal(restored[12] ?? "") ?? "0.00";
      if (acctName && acctName.length <= 120 && (acctCurrency === "ARS" || acctCurrency === "USD")) {
        seededAccounts.push({
          name: acctName,
          kind: acctKind,
          currency_code: acctCurrency,
          opening_balance: acctBalance,
          ...(acctKind === "credit" ? { card: decodeCardCell(restored[13] ?? "", acctName) } : {}),
        });
      }
      continue;
    }

    const [day, type, group, amountText, unit, sourceAccount, card, payments, note] = raw.map(restoreProtectedText);
    const cleanedSandiaAmount = sandia ? String(amountText ?? "").trim().replace(/^\$\s*/, "") : amountText;
    const cells = sandia ? [
      "movimiento", day, type === "Ingreso" ? "income" : type === "Egreso" ? "expense" : type === "Transferencia" ? "transfer" : "",
      "", sourceAccount, "", "", "", "", group, unit, cleanedSandiaAmount, "",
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
    if (currency !== "ARS" && currency !== "USD") {
      issues.push("La moneda debe ser ARS o USD.");
    }
    if (!amount) issues.push("El importe debe ser positivo.");
    if ((description ?? "").length > 240) {
      issues.push("La descripción supera 240 caracteres.");
    }

    if (kind === "transfer") {
      // Retrocompatibilidad: desdobla filas antiguas de tipo transfer en egreso + ingreso.
      const baseIssues = issues.filter(Boolean);
      if (category?.trim()) baseIssues.push("Una transferencia no lleva categoría.");
      const srcName = (account ?? "").trim();
      const dstName = (destination ?? "").trim();
      const noteText = (description ?? "").trim();
      const makeNote = (prefix: string) =>
        `${prefix}${noteText ? ` · ${noteText}` : ""}`.slice(0, 240);

      if (srcName || !dstName) {
        rows.push({
          line: index + 2,
          date: date ?? "",
          kind: "expense",
          account: srcName,
          destination: "",
          category: "Traspaso entre cuentas",
          currency: currency ?? "",
          amount: amount ?? rawAmount ?? "",
          description: makeNote(`Traspaso hacia ${dstName || "otra cuenta"}`),
          issues: [...baseIssues],
        });
      }
      if (dstName) {
        rows.push({
          line: index + 2,
          date: date ?? "",
          kind: "income",
          account: dstName,
          destination: "",
          category: "Traspaso entre cuentas",
          currency: currency ?? "",
          amount: amount ?? rawAmount ?? "",
          description: makeNote(`Traspaso desde ${srcName || "otra cuenta"}`),
          issues: [...baseIssues],
        });
      }
      continue;
    }

    if (kind === "income" || kind === "expense") {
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

  return {
    rows,
    skippedAccountRows,
    ...(seededAccounts.length ? { seededAccounts } : {}),
  };
}

export type CsvPreviewState = {
  status: "idle" | "ready" | "error" | "success";
  message: string;
  rows: CsvPreviewRow[];
  fileName?: string;
  detectedOwner?: string;
  format?: string;
  sheets?: { name: string; rows: number; imported: boolean; kind?: "movements" | "accounts" | "categories" }[];
  batchId?: string;
  newAccounts?: { id: string; name: string; currency_code: string; kind: string; opening_balance?: string; card?: ImportCard }[];
  newCategories?: { id: string; name: string; kind: string; icon?: string | null; icon_color?: string | null }[];
  accounts?: { id: string; name: string; currency: string; kind?: string; opening_balance?: string; icon?: string | null; icon_color?: string | null; card?: ImportCard }[];
  categories?: { id: string; name: string; kind: string; icon?: string | null; icon_color?: string | null }[];
  totalRows: number;
  invalidRows: number;
  skippedAccountRows: number;
  importedCount?: number;
  skippedDuplicates?: number;
  translatedTransfers?: number;
  mergedPairs?: number;
  pendingAlertsCount?: number;
};
