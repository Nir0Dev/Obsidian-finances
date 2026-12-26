import XLSX from "xlsx";
import { CARD_SHEET_COLUMNS, cardNetworkLabel, type ImportCard } from "./import-card.ts";

export const XLSX_CONTENT_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export type WorkbookCategoryRow = {
  name: string;
  kind: "income" | "expense";
  icon?: string | null;
  icon_color?: string | null;
};

export type WorkbookAccountRow = {
  name: string;
  kind: string;
  currency_code: string;
  opening_balance: string;
  card?: ImportCard;
};

export type WorkbookMovementRow = {
  date: string;
  kind: "income" | "expense" | string;
  category: string;
  amount: string;
  currency: string;
  account: string;
  description: string;
};

export type WorkbookInput = {
  categories?: readonly WorkbookCategoryRow[];
  accounts?: readonly WorkbookAccountRow[];
  movements?: readonly WorkbookMovementRow[];
};

const ACCOUNT_KIND_LABELS: Record<string, string> = {
  bank: "Banco",
  wallet: "Billetera virtual",
  cash: "Efectivo",
  credit: "Tarjeta de crédito",
  investment: "Inversión",
  other: "Otra",
};

export function accountKindLabel(kind: string): string {
  return ACCOUNT_KIND_LABELS[kind] ?? "Otra";
}

export function movementKindLabel(kind: string): string {
  return kind === "income" ? "Ingreso" : "Egreso";
}

export function protectFormulaText(value: string): string {
  if (!value) return "";
  const needsProtection =
    /^[=+@\t\r]/.test(value) ||
    (value.startsWith("-") && !/^-?\d+(?:\.\d{1,2})?$/.test(value));
  return value.startsWith("'") || needsProtection ? `'${value}` : value;
}

export function formatDecimalText(raw: string | null | undefined): string {
  const cleaned = String(raw ?? "").trim().replace(/^\$\s*/, "");
  if (!cleaned) return "0.00";
  const normalized = cleaned.replace(",", ".");
  if (!/^-?(?:0|[1-9]\d{0,17})(?:\.\d{1,2})?$/.test(normalized)) {
    return cleaned;
  }
  const negative = normalized.startsWith("-");
  const unsigned = negative ? normalized.slice(1) : normalized;
  const [integer, fraction = ""] = unsigned.split(".");
  const formatted = `${integer}.${fraction.padEnd(2, "0")}`;
  if (formatted === "0.00") return "0.00";
  return negative ? `-${formatted}` : formatted;
}

function buildTextSheet(rows: string[][], colWidths: number[]): XLSX.WorkSheet {
  const sheet: XLSX.WorkSheet = {};
  const rowCount = rows.length;
  const colCount = rows[0]?.length ?? 0;

  for (let r = 0; r < rowCount; r++) {
    const row = rows[r];
    for (let c = 0; c < colCount; c++) {
      const address = XLSX.utils.encode_cell({ r, c });
      sheet[address] = {
        v: String(row[c] ?? ""),
        t: "s",
      };
    }
  }

  if (rowCount > 0 && colCount > 0) {
    sheet["!ref"] = XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: rowCount - 1, c: colCount - 1 },
    });
  }
  sheet["!cols"] = colWidths.map(wch => ({ wch }));
  return sheet;
}

function cardCells({ kind, card }: WorkbookAccountRow): string[] {
  if (kind !== "credit" || !card) return CARD_SHEET_COLUMNS.map(() => "");
  return [
    protectFormulaText(card.bank),
    cardNetworkLabel(card.network),
    card.last_four,
    card.credit_limit,
    card.closing_day,
    card.due_day,
    card.tracking_from,
  ];
}

export function buildFinanceWorkbook(input: WorkbookInput): Uint8Array {
  const workbook = XLSX.utils.book_new();

  const categoryRows: string[][] = [
    ["Nombre", "Tipo", "Color", "Ícono"],
    ...(input.categories ?? []).map(category => [
      protectFormulaText(category.name.trim()),
      movementKindLabel(category.kind),
      (category.icon_color ?? "").trim(),
      (category.icon ?? "").trim(),
    ]),
  ];
  XLSX.utils.book_append_sheet(
    workbook,
    buildTextSheet(categoryRows, [24, 12, 12, 18]),
    "Categorías",
  );

  const accountRows: string[][] = [
    ["Nombre", "Tipo", "Moneda", "Saldo inicial", ...CARD_SHEET_COLUMNS],
    ...(input.accounts ?? []).map(account => [
      protectFormulaText(account.name.trim()),
      accountKindLabel(account.kind),
      account.currency_code.trim().toUpperCase(),
      formatDecimalText(account.opening_balance),
      ...cardCells(account),
    ]),
  ];
  XLSX.utils.book_append_sheet(
    workbook,
    buildTextSheet(accountRows, [24, 20, 10, 16, 18, 18, 11, 18, 14, 19, 18]),
    "Cuentas",
  );

  const movementRows: string[][] = [
    ["Fecha", "Tipo", "Categoría", "Monto", "Moneda", "Cuenta", "Tarjeta", "Cuotas", "Descripción"],
    ...(input.movements ?? []).map(movement => [
      movement.date.trim(),
      movementKindLabel(movement.kind),
      protectFormulaText(movement.category.trim()),
      formatDecimalText(movement.amount),
      movement.currency.trim().toUpperCase(),
      protectFormulaText(movement.account.trim()),
      "",
      "",
      protectFormulaText(movement.description.trim()),
    ]),
  ];
  XLSX.utils.book_append_sheet(
    workbook,
    buildTextSheet(movementRows, [12, 10, 22, 14, 10, 22, 12, 10, 42]),
    "Movimientos",
  );

  const output = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return new Uint8Array(output);
}

export function buildTemplateWorkbook(): Uint8Array {
  return buildFinanceWorkbook({
    categories: [
      { name: "Comida", kind: "expense", icon_color: "#eda100", icon: "food" },
      { name: "Sueldo", kind: "income", icon_color: "#1baf7a", icon: "salary" },
    ],
    accounts: [
      { name: "Cuenta de ejemplo", kind: "bank", currency_code: "ARS", opening_balance: "0.00" },
    ],
    movements: [
      {
        date: "2026-01-15",
        kind: "expense",
        category: "Comida",
        amount: "1500.00",
        currency: "ARS",
        account: "Cuenta de ejemplo",
        description: "EJEMPLO FICTICIO: reemplazar por datos propios",
      },
    ],
  });
}

export function obsidianWorkbookFilename(sourceName: string): string {
  const base = sourceName
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${base || "obsidian-finances"}-plantilla-obsidian.xlsx`;
}
