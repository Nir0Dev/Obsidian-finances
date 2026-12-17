import { parsePositiveAmount } from "../../lib/money.ts";
import type { CsvPreviewRow } from "./finance-csv-import.ts";
import {
  hasTransferSignal,
  inferCounterpartyAccount,
  suggestsOwnTransfer,
  type OwnAccountRef,
} from "./import-owner.ts";

export type TranslatedImportResult = {
  rows: CsvPreviewRow[];
  translatedCount: number;
  mergedCount: number;
};

const STALE_CATEGORY_ISSUES = new Set([
  "Falta la categoría.",
  "Elegí una categoría propia compatible; resolvé nombres ambiguos.",
]);

function dayDifference(dateA: string, dateB: string): number {
  const a = Date.parse(`${dateA}T12:00:00Z`);
  const b = Date.parse(`${dateB}T12:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Infinity;
  return Math.round(Math.abs(a - b) / 86_400_000);
}

function withinOneBusinessDay(dateA: string, dateB: string): boolean {
  const diff = dayDifference(dateA, dateB);
  if (diff <= 1) return true;
  if (diff > 3) return false;
  const earlier = dateA < dateB ? dateA : dateB;
  const later = dateA < dateB ? dateB : dateA;
  const earlierDow = new Date(`${earlier}T12:00:00Z`).getUTCDay(); // 5 = Fri, 6 = Sat
  const laterDow = new Date(`${later}T12:00:00Z`).getUTCDay(); // 1 = Mon
  return (earlierDow === 5 && laterDow === 1) || (earlierDow === 6 && laterDow === 1);
}

function cleanTransferIssues(issues: string[]): string[] {
  return issues.filter(issue => !STALE_CATEGORY_ISSUES.has(issue));
}

function pickMergedDescription(primary: string, secondary: string): string {
  const a = primary.trim();
  const b = secondary.trim();
  if (!a) return b.slice(0, 240);
  if (!b) return a.slice(0, 240);
  if (a.toLowerCase() === b.toLowerCase()) return a.slice(0, 240);
  const combined = `${a} · ${b}`;
  if (combined.length <= 240) return combined;
  return (a.length >= b.length ? a : b).slice(0, 240);
}

function extractOperationCode(description: string): string | null {
  const match = description.match(/\bop\.?\s*(\d{5,})\b/i);
  return match ? match[1] : null;
}

export function translateOwnTransfers(
  inputRows: CsvPreviewRow[],
  owner: string,
  accounts: readonly OwnAccountRef[],
): TranslatedImportResult {
  // Pass 0: Mark repeated operation codes (same day, account, currency, exact amount, Op. XXXXX) as duplicate.
  const seenOpKeys = new Set<string>();
  const rows = inputRows.map(row => {
    const opCode = extractOperationCode(row.description);
    const amount = parsePositiveAmount(row.amount);
    if (!opCode || !amount) return row;
    const key = JSON.stringify([row.date, row.account.trim(), row.currency, amount, opCode]);
    if (seenOpKeys.has(key)) {
      return { ...row, duplicate: true };
    }
    seenOpKeys.add(key);
    return row;
  });

  const mergedDrop = new Set<number>();
  const replacements = new Map<number, CsvPreviewRow>();
  let translatedCount = 0;
  let mergedCount = 0;

  // Pass 1: Pair mirror legs (expense + income, same currency & exact amount, within ±1 business day).
  const paired = new Set<number>();
  for (let i = 0; i < rows.length; i++) {
    if (paired.has(i)) continue;
    const rowA = rows[i];
    if (rowA.kind !== "expense" && rowA.kind !== "income") continue;
    const amountA = parsePositiveAmount(rowA.amount);
    if (!amountA || !["ARS", "USD"].includes(rowA.currency)) continue;

    let bestIndex = -1;
    let bestDiff = Infinity;

    for (let j = i + 1; j < rows.length; j++) {
      if (paired.has(j)) continue;
      const rowB = rows[j];
      if (rowB.kind === rowA.kind || (rowB.kind !== "expense" && rowB.kind !== "income")) continue;
      if (rowB.currency !== rowA.currency) continue;
      if (parsePositiveAmount(rowB.amount) !== amountA) continue;
      if (!withinOneBusinessDay(rowA.date, rowB.date)) continue;

      const exp = rowA.kind === "expense" ? rowA : rowB;
      const inc = rowA.kind === "income" ? rowA : rowB;
      // Same known non-empty account cannot be both source and destination.
      if (exp.account && inc.account && exp.account === inc.account) continue;

      const hasSignal =
        hasTransferSignal(exp.description) ||
        hasTransferSignal(inc.description) ||
        suggestsOwnTransfer(exp.description, owner, accounts, exp.account) ||
        suggestsOwnTransfer(inc.description, owner, accounts, inc.account);
      if (!hasSignal) continue;

      const diff = dayDifference(rowA.date, rowB.date);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIndex = j;
      }
    }

    if (bestIndex !== -1) {
      paired.add(i);
      paired.add(bestIndex);
      const rowB = rows[bestIndex];
      const exp = rowA.kind === "expense" ? rowA : rowB;
      const inc = rowA.kind === "income" ? rowA : rowB;
      const description = pickMergedDescription(exp.description, inc.description);
      let source = exp.account;
      let destination = inc.account;
      if (!source && destination) {
        source = inferCounterpartyAccount(description, destination, exp.currency, accounts) ?? "";
      } else if (source && !destination) {
        destination = inferCounterpartyAccount(description, source, exp.currency, accounts) ?? "";
      }
      replacements.set(i, {
        ...exp,
        kind: "transfer",
        account: source,
        destination,
        category: "",
        description,
        duplicate: Boolean(exp.duplicate && inc.duplicate),
        issues: cleanTransferIssues(exp.issues),
      });
      mergedDrop.add(bestIndex);
      mergedCount++;
      translatedCount++;
    }
  }

  // Pass 2: Translate remaining single-leg rows confirmed as own transfers.
  const output: CsvPreviewRow[] = [];
  for (let i = 0; i < rows.length; i++) {
    if (mergedDrop.has(i)) continue;
    const replaced = replacements.get(i);
    if (replaced) {
      output.push(replaced);
      continue;
    }

    const row = rows[i];
    if (
      (row.kind === "expense" || row.kind === "income") &&
      suggestsOwnTransfer(row.description, owner, accounts, row.account)
    ) {
      const counterparty =
        inferCounterpartyAccount(row.description, row.account, row.currency, accounts) ?? "";
      const account = row.kind === "expense" ? row.account : counterparty;
      const destination = row.kind === "income" ? row.account : counterparty;
      output.push({
        ...row,
        kind: "transfer",
        account,
        destination,
        category: "",
        issues: cleanTransferIssues(row.issues),
      });
      translatedCount++;
      continue;
    }

    output.push(row);
  }

  return { rows: output, translatedCount, mergedCount };
}
