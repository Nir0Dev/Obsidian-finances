import { parsePositiveAmount } from "../../lib/money.ts";
import type { CsvPreviewRow } from "./finance-csv-import.ts";

function normalizeConcept(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

const GENERIC_CATEGORIES = new Set([
  "",
  "OTROS",
  "OTROS INGRESOS",
  "OTROS GASTOS",
  "OTROS EGRESOS",
  "SIN CATEGORIA",
  "VARIOS",
  "GENERAL",
  "TRANSFERENCIA",
  "TRANSFERENCIAS",
]);

function isGenericCategory(category: string): boolean {
  return GENERIC_CATEGORIES.has(normalizeConcept(category));
}

const SALARY_PATTERNS = [
  /\bPAGO DE HABERES\b/,
  /\bACRED\.?\s*HABERES\b/,
  /\bHABERES\b/,
  /\bSUELDO\b/,
  /\bAGUINALDO\b/,
  /\bSAC\b/,
  /\bADELANTO PARA TRANSF\b/,
  /\bADELANTO DE HABERES\b/,
  /\bADELANTO DE SUELDO\b/,
];

const INCOMING_TRANSFER_PATTERNS = [
  /\bTRANSFERENCIA RECIBIDA\b/,
  /\bTRANSF\.?\s*RECIBIDA\b/,
  /\bTRASPASO DESDE\b/,
  /\bACREDITACION\b/,
  /\bDEPOSITO EN EFECTIVO\b/,
];

const REFUND_OR_YIELD_PATTERNS = [
  /\bRENDIMIENTO DIARIO\b/,
  /\bINTERESES GANADOS\b/,
  /\bRENDIMIENTOS\b/,
  /\bREINTEGRO\b/,
  /\bDEVOLUCION\b/,
  /\bCASHBACK\b/,
];

const INCOME_ONLY_CATEGORIES = new Set([
  "SUELDO",
  "HABERES",
  "SALARIO",
  "AGUINALDO",
  "OTROS INGRESOS",
  "INGRESOS",
  "INGRESO",
  "HONORARIOS",
]);

const DEBT_PATTERNS = [
  /\bPAGO DE TARJETA\b/,
  /\bPAGO VISA\b/,
  /\bCUENTA VISA NRO\b/,
  /\bPAGO DE RESUMEN TARJETA\b/,
  /\bPAGO RESUMEN TARJETA\b/,
];

const INVESTMENT_PATTERNS = [
  /\bRENDIMIENTO DIARIO\b/,
  /\bINTERESES GANADOS\b/,
  /\bRENDIMIENTOS\b/,
];

const TRANSPORT_PATTERNS = [
  /\bRECARGA DE TRANSPORTE SUBE\b/,
  /\bCARGA SUBE\b/,
  /\bRECARGA SUBE\b/,
];

export function detectMislabelledIncome(row: {
  kind: string;
  category: string;
  description: string;
}): string | null {
  if (row.kind !== "expense") return null;

  const concept = normalizeConcept(row.description);
  const category = normalizeConcept(row.category);

  if (SALARY_PATTERNS.some(pattern => pattern.test(concept))) {
    return "Concepto salarial marcado como Egreso";
  }
  if (INCOMING_TRANSFER_PATTERNS.some(pattern => pattern.test(concept))) {
    return "Transferencia o acreditación recibida marcada como Egreso";
  }
  if (REFUND_OR_YIELD_PATTERNS.some(pattern => pattern.test(concept))) {
    return "Rendimiento o reintegro marcado como Egreso";
  }
  if (INCOME_ONLY_CATEGORIES.has(category)) {
    return `Categoría «${row.category.trim()}» marcada como Egreso`;
  }
  return null;
}

export function suggestIncomeCategory(description: string, existingCategory = ""): string {
  const concept = normalizeConcept(description);
  if (SALARY_PATTERNS.some(pattern => pattern.test(concept))) return "Sueldo";
  if (INVESTMENT_PATTERNS.some(pattern => pattern.test(concept))) return "Inversiones";
  const trimmed = existingCategory.trim();
  if (trimmed && !isGenericCategory(trimmed)) return trimmed;
  return "Otros ingresos";
}

export function classifyBankConcept(
  description: string,
  kind: "income" | "expense",
  existingCategory = "",
): string {
  const trimmedExisting = existingCategory.trim();
  const generic = isGenericCategory(trimmedExisting);
  if (!generic) return trimmedExisting;

  const concept = normalizeConcept(description);

  if (kind === "income") {
    if (SALARY_PATTERNS.some(pattern => pattern.test(concept))) return "Sueldo";
    if (INVESTMENT_PATTERNS.some(pattern => pattern.test(concept))) return "Inversiones";
    return "Otros ingresos";
  }

  if (DEBT_PATTERNS.some(pattern => pattern.test(concept))) return "Deudas";
  if (TRANSPORT_PATTERNS.some(pattern => pattern.test(concept))) return "Transporte";
  return "Otros gastos";
}

function extractOperationCode(description: string): string | null {
  const match = description.match(/\bop\.?\s*(\d{5,})\b/i);
  return match ? match[1] : null;
}

export function classifyImportRows(rows: CsvPreviewRow[]): CsvPreviewRow[] {
  const seenOpKeys = new Set<string>();

  return rows.map(row => {
    let duplicate = row.duplicate;
    const opCode = extractOperationCode(row.description);
    const amount = parsePositiveAmount(row.amount);
    if (opCode && amount) {
      const key = JSON.stringify([row.date, row.account.trim(), row.currency, amount, opCode]);
      if (seenOpKeys.has(key)) {
        duplicate = true;
      } else {
        seenOpKeys.add(key);
      }
    }

    if (row.kind !== "income" && row.kind !== "expense") {
      return duplicate ? { ...row, duplicate } : row;
    }

    const suspectedReason = detectMislabelledIncome(row);
    const category = classifyBankConcept(row.description, row.kind, row.category);
    const issues = category
      ? row.issues.filter(issue => issue !== "Falta la categoría.")
      : row.issues;

    return {
      ...row,
      category,
      duplicate,
      issues,
      ...(suspectedReason ? { suspectedIncome: true, suspectedIncomeReason: suspectedReason } : {}),
    };
  });
}
