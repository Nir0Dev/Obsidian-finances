import { decimalToCents } from "../../lib/money.ts";
import { convertCents } from "../exchange/exchange.ts";

export type CardCurrency = "ARS" | "USD";
export type CardAmounts = { debtCents: number; limitCents: number | null };
export type PortfolioCard = CardAmounts & { currency: CardCurrency };

function safe(value: bigint | number): number {
  const cents = Number(value);
  if (!Number.isSafeInteger(cents)) throw new RangeError("Importe fuera de rango.");
  return cents;
}

export function parseCardCents(value: string | number): number {
  return safe(decimalToCents(String(value)));
}

function percent(used: number, limit: number | null) {
  if (limit === null || limit <= 0) return { usedPercent: null, fillPercent: null };
  // Keep one decimal point; the progress bar is capped, not the financial value.
  const usedPercent = Number((BigInt(used) * 1000n + BigInt(limit) / 2n) / BigInt(limit)) / 10;
  return { usedPercent, fillPercent: Math.min(100, usedPercent) };
}

export function cardUsage({ debtCents: debt, limitCents: limit }: CardAmounts) {
  const debtCents = Math.max(0, safe(debt));
  const limitCents = limit === null || safe(limit) <= 0 ? null : limit;
  return {
    debtCents, limitCents,
    availableCents: limitCents === null ? null : Math.max(0, limitCents - debtCents),
    overLimitCents: limitCents === null ? null : Math.max(0, debtCents - limitCents),
    ...percent(debtCents, limitCents),
  };
}

function emptyBucket() { return { count: 0, knownLimits: 0, debtCents: 0, usedCents: 0, availableCents: 0, limitCents: 0 }; }

export function summarizeCards(cards: ReadonlyArray<PortfolioCard>, currency: CardCurrency, arsPerUsd: number | string | null) {
  const native = { ARS: emptyBucket(), USD: emptyBucket() };
  for (const card of cards) {
    const bucket = native[card.currency];
    const usage = cardUsage(card);
    bucket.count++;
    bucket.debtCents = safe(bucket.debtCents + usage.debtCents);
    if (usage.limitCents !== null) {
      bucket.knownLimits++;
      bucket.usedCents = safe(bucket.usedCents + usage.debtCents);
      bucket.limitCents = safe(bucket.limitCents + usage.limitCents);
      bucket.availableCents = safe(bucket.availableCents + usage.availableCents!);
    }
  }
  const rate = String(arsPerUsd ?? "");
  const valid = /^\d{1,18}(?:\.\d{1,12})?$/.test(rate) && Number(rate) > 0;
  const from = currency === "ARS" ? "USD" : "ARS";
  const local = native[currency], foreign = native[from];
  const sum = (key: "debtCents" | "usedCents" | "limitCents" | "availableCents") => {
    if (foreign[key] === 0) return local[key];
    if (!valid) return null;
    return safe(BigInt(local[key]) + convertCents(BigInt(foreign[key]), from, currency, rate));
  };
  const knownLimits = local.knownLimits + foreign.knownLimits;
  const limitCents = knownLimits ? sum("limitCents") : null;
  const usedCents = knownLimits ? sum("usedCents") : null;
  const availableCents = knownLimits ? sum("availableCents") : null;
  return {
    count: cards.length, knownLimits, partial: knownLimits < cards.length, currency,
    estimated: valid && (foreign.limitCents > 0 || foreign.debtCents > 0),
    debtCents: sum("debtCents"), limitCents, availableCents, usedCents, native,
    ...percent(usedCents ?? 0, usedCents === null ? null : limitCents),
  };
}

// All arguments are calendar dates, never ambiguous local instants. UTC is only
// used for day arithmetic; JS Date parsing of timestamps is not used for cutoffs.
const DAY = 86_400_000;
function calendar(iso: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new RangeError("Fecha inválida.");
  const date = new Date(iso + "T00:00:00.000Z");
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== iso) throw new RangeError("Fecha inválida.");
  return date;
}
function atMonth(date: Date, deltaMonth: number, day: number) {
  if (!Number.isInteger(day) || day < 1 || day > 31) throw new RangeError("Día inválido.");
  const last = new Date(date);
  last.setUTCDate(1);
  last.setUTCMonth(last.getUTCMonth() + deltaMonth + 1, 0);
  last.setUTCDate(Math.min(day, last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}

export function statementDatesFor(dateISO: string, closeDay: number | null, dueDay: number | null) {
  const day = calendar(dateISO);
  if (closeDay == null) return { closeDate: null, dueDate: null };
  const candidate = atMonth(day, 0, closeDay);
  const closeDate = candidate >= dateISO ? candidate : atMonth(day, 1, closeDay);
  if (dueDay == null) return { closeDate, dueDate: null };
  const close = calendar(closeDate);
  const sameMonth = atMonth(close, 0, dueDay);
  return { closeDate, dueDate: sameMonth > closeDate ? sameMonth : atMonth(close, 1, dueDay) };
}

export function dayCountdown(dateISO: string | null, todayISO: string) {
  return dateISO ? (calendar(dateISO).getTime() - calendar(todayISO).getTime()) / DAY : null;
}

export function statementReconciliation(input: {
  recordedCents: number; officialCents: number | null; adjustmentCents?: number; paidCents: number;
}) {
  const recordedCents = safe(safe(input.recordedCents) + safe(input.adjustmentCents ?? 0));
  const officialCents = input.officialCents === null ? null : safe(input.officialCents);
  const paidCents = safe(input.paidCents);
  if (paidCents < 0) throw new RangeError("Pago inválido.");
  const differenceCents = officialCents === null ? null : safe(officialCents - recordedCents);
  const basisCents = officialCents ?? recordedCents;
  return {
    recordedCents, officialCents, paidCents, differenceCents,
    pendingCents: Math.max(0, safe(basisCents - paidCents)),
    // A surplus against this statement is not necessarily a credit balance
    // across the whole account: purchases after closing may still be open.
    paymentExcessCents: officialCents !== null && differenceCents === 0
      ? Math.max(0, safe(paidCents - Math.max(0, officialCents))) : null,
  };
}
