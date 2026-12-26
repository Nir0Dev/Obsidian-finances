import { centsToDecimal, decimalToCents } from "../../lib/money.ts";

export type ParsedAmountCandidate = {
  raw: string;
  decimal: string;
  cents: bigint;
  currency: "ARS" | "USD" | null;
};

const WORD_NUMBERS: Record<string, number> = {
  un: 1,
  uno: 1,
  una: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
  trece: 13,
  catorce: 14,
  quince: 15,
  dieciseis: 16,
  diecisiete: 17,
  dieciocho: 18,
  diecinueve: 19,
  veinte: 20,
  veinticinco: 25,
  treinta: 30,
  cuarenta: 40,
  cincuenta: 50,
  sesenta: 60,
  setenta: 70,
  ochenta: 80,
  noventa: 90,
  cien: 100,
  ciento: 100,
  doscientos: 200,
  trescientos: 300,
  cuatrocientos: 400,
  quinientos: 500,
};

function stripAccents(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function detectCurrencyNear(prefix: string, suffix: string): "ARS" | "USD" | null {
  const pre = stripAccents(prefix);
  const suf = stripAccents(suffix);
  if (/(?:^|[\s(])(?:usd|u\$s|us\$|u\$d|dolares?|dolar|verdes?)\s*$/.test(pre)) return "USD";
  if (/^\s*(?:usd|u\$s|us\$|u\$d|dolares?|dolar|verdes?)(?:$|[\s.,;!?])/.test(suf)) return "USD";
  if (/(?:^|[\s(])(?:ars|pesos?)\s*$/.test(pre)) return "ARS";
  if (/^\s*(?:ars|pesos?)(?:$|[\s.,;!?])/.test(suf)) return "ARS";
  return null;
}

/**
 * Parses a numeric token in Argentine or standard decimal notation into cents.
 * Examples:
 * - "5000" -> 500000n
 * - "5.000" -> 500000n
 * - "5.000,50" -> 500050n
 * - "1.250.000,75" -> 125000075n
 * - "5000,50" -> 500050n
 * - "12.50" -> 1250n
 * - "12,5" -> 1250n
 */
export function parseArgentineNumberToCents(raw: string): bigint | null {
  const cleaned = raw.trim().replace(/\s+/g, "");
  if (!cleaned || !/^\d[\d.,]*$/.test(cleaned)) return null;

  const hasDot = cleaned.includes(".");
  const hasComma = cleaned.includes(",");

  let normalized: string;
  if (hasDot && hasComma) {
    const lastDot = cleaned.lastIndexOf(".");
    const lastComma = cleaned.lastIndexOf(",");
    if (lastComma > lastDot) {
      // 1.234,56 (Argentine standard)
      const [intPart, decPart] = cleaned.split(",");
      if (!/^\d{1,3}(?:\.\d{3})+$/.test(intPart) && !/^\d+$/.test(intPart.replace(/\./g, ""))) return null;
      if (decPart.length > 2) return null;
      normalized = `${intPart.replace(/\./g, "")}.${decPart}`;
    } else {
      // 1,234.56 (US format)
      const [intPart, decPart] = cleaned.split(".");
      if (decPart.length > 2) return null;
      normalized = `${intPart.replace(/,/g, "")}.${decPart}`;
    }
  } else if (hasComma) {
    const parts = cleaned.split(",");
    if (parts.length === 2 && parts[1].length >= 1 && parts[1].length <= 2) {
      normalized = `${parts[0]}.${parts[1]}`;
    } else if (parts.every((p, i) => (i === 0 ? /^\d{1,3}$/.test(p) : /^\d{3}$/.test(p)))) {
      normalized = parts.join("");
    } else {
      return null;
    }
  } else if (hasDot) {
    const parts = cleaned.split(".");
    if (parts.length === 2 && parts[1].length >= 1 && parts[1].length <= 2) {
      normalized = `${parts[0]}.${parts[1]}`;
    } else if (parts.every((p, i) => (i === 0 ? /^\d{1,3}$/.test(p) : /^\d{3}$/.test(p)))) {
      normalized = parts.join("");
    } else {
      return null;
    }
  } else {
    normalized = cleaned;
  }

  try {
    const cents = decimalToCents(normalized);
    return cents > 0n ? cents : null;
  } catch {
    return null;
  }
}

function scaleNumberStringToCents(raw: string, multiplier: bigint): bigint | null {
  const cleaned = raw.trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,3})?$/.test(cleaned)) return null;
  const [intStr, decStr = ""] = cleaned.split(".");
  const paddedDec = decStr.padEnd(3, "0");
  // Convert to thousandths of the unit, multiply by multiplier * 100 / 1000
  const thousandths = BigInt(intStr) * 1000n + BigInt(paddedDec);
  const cents = (thousandths * multiplier) / 10n;
  return cents > 0n ? cents : null;
}

/**
 * Extracts all plausible positive monetary amounts from a free-text Spanish message.
 * Ignores dates (e.g. 2026-12-25, 15/11/2026, 15/11) and clock times (e.g. 14:30).
 */
export function extractAmountsFromText(text: string): ParsedAmountCandidate[] {
  const results: ParsedAmountCandidate[] = [];
  const seen = new Set<string>();
  const add = (raw: string, cents: bigint, currency: "ARS" | "USD" | null) => {
    if (cents <= 0n) return;
    const decimal = centsToDecimal(cents);
    const key = `${decimal}:${currency ?? ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ raw, decimal, cents, currency });
  };

  // Mask ISO dates, dd/mm(/yyyy) dates, and hh:mm times so their digits aren't treated as amounts.
  const masked = text
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, "          ")
    .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, (m) => " ".repeat(m.length))
    .replace(/\b\d{1,2}:\d{2}\b/g, (m) => " ".repeat(m.length));

  const folded = stripAccents(masked);
  const consumedRanges: Array<[number, number]> = [];
  const overlapsConsumed = (start: number, end: number) =>
    consumedRanges.some(([s, e]) => start < e && end > s);

  // 1. "media luca" / "medio palo"
  for (const match of folded.matchAll(/\bmedia\s+luca\b/g)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    consumedRanges.push([start, end]);
    const currency = detectCurrencyNear(folded.slice(Math.max(0, start - 16), start), folded.slice(end, end + 16));
    add(match[0], 50000n, currency ?? "ARS");
  }
  for (const match of folded.matchAll(/\bmedio\s+palo\b/g)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    consumedRanges.push([start, end]);
    const currency = detectCurrencyNear(folded.slice(Math.max(0, start - 16), start), folded.slice(end, end + 16));
    add(match[0], 50_000_000n, currency ?? "ARS");
  }

  // 2. Numeric + multiplier: "5 mil", "5,5 mil", "12 lucas", "5 lucas y media", "15k", "2 palos y medio"
  const multRegex =
    /(?:u\$s|us\$|u\$d|usd|ars|\$)?\s*(\d+(?:[.,]\d{1,2})?)\s*(k|mil|lucas?|palos?)(?:\s+y\s+medi[ao])?\b/gi;
  for (const match of folded.matchAll(multRegex)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (overlapsConsumed(start, end)) continue;
    const numStr = match[1];
    const unit = match[2].toLowerCase();
    const hasHalf = /\by\s+medi[ao]$/.test(match[0]);
    const mult = unit.startsWith("palo") ? 1_000_000n : 1_000n;
    const baseCents = scaleNumberStringToCents(numStr, mult);
    if (!baseCents) continue;
    const totalCents = hasHalf ? baseCents + (mult * 100n) / 2n : baseCents;
    consumedRanges.push([start, end]);
    const prefix = folded.slice(Math.max(0, start - 16), start) + " " + match[0].slice(0, match[0].indexOf(numStr));
    const suffix = folded.slice(end, end + 16);
    const currency = detectCurrencyNear(prefix, suffix);
    add(match[0].trim(), totalCents, currency);
  }

  // 3. Word number + multiplier: "cinco mil", "dos lucas", "un palo", "diez lucas y media"
  const wordKeys = Object.keys(WORD_NUMBERS).join("|");
  const wordMultRegex = new RegExp(
    `\\b(${wordKeys})\\s+(mil|lucas?|palos?)(?:\\s+y\\s+medi[ao])?\\b`,
    "gi",
  );
  for (const match of folded.matchAll(wordMultRegex)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (overlapsConsumed(start, end)) continue;
    const wordVal = WORD_NUMBERS[match[1].toLowerCase()];
    if (!wordVal) continue;
    const unit = match[2].toLowerCase();
    const hasHalf = /\by\s+medi[ao]$/.test(match[0]);
    const mult = unit.startsWith("palo") ? 1_000_000n : 1_000n;
    const totalCents = BigInt(wordVal) * mult * 100n + (hasHalf ? (mult * 100n) / 2n : 0n);
    consumedRanges.push([start, end]);
    const currency = detectCurrencyNear(folded.slice(Math.max(0, start - 16), start), folded.slice(end, end + 16));
    add(match[0].trim(), totalCents, currency);
  }

  // 4. Plain / formatted numbers: "$5.000,50", "5000", "USD 45.50", "12.500"
  const numRegex = /(?:^|[^\dA-Za-z])(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?=$|[^\dA-Za-z])/g;
  for (const match of folded.matchAll(numRegex)) {
    const rawNum = match[1];
    const matchStart = (match.index ?? 0) + match[0].indexOf(rawNum);
    const matchEnd = matchStart + rawNum.length;
    if (overlapsConsumed(matchStart, matchEnd)) continue;

    // Skip numbers immediately preceded by "el " or "dia " like "el 15" when they look like day-of-month,
    // UNLESS they also have a currency sign or are > 31.
    const prefix = folded.slice(Math.max(0, matchStart - 16), matchStart);
    const suffix = folded.slice(matchEnd, matchEnd + 16);
    const currency = detectCurrencyNear(prefix, suffix);
    const hasCurrencySign = /\$\s*$/.test(prefix);

    const cents = parseArgentineNumberToCents(rawNum);
    if (!cents) continue;

    // Ignore 4-digit years like 2025, 2026 when preceded by "en ", "de ", "del ", "ano " and without currency
    if (!currency && !hasCurrencySign && /^(?:19\d{2}|20\d{2})$/.test(rawNum) && /(?:en|de|del|ano)\s+$/.test(prefix)) {
      continue;
    }

    // Ignore day-of-month like "el 15 de noviembre" when <= 31 and followed by " de <month>"
    if (
      !currency &&
      !hasCurrencySign &&
      cents <= 3100n &&
      cents % 100n === 0n &&
      /^\s+de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b/.test(suffix)
    ) {
      continue;
    }

    add(rawNum, cents, currency);
  }

  return results;
}

export type AmountVerification =
  | { ok: true; decimal: string; cents: bigint; currency: "ARS" | "USD" | null }
  | { ok: false; reason: "missing_in_text" | "invalid_model_amount" | "mismatch"; candidates: ParsedAmountCandidate[] };

/**
 * Verifies that the amount returned by the model matches an amount parsed independently
 * from the user's own text. Prevents any LLM arithmetic or hallucination error.
 */
export function verifyModelAmount(
  userTexts: string | string[],
  modelAmount: string | number | null | undefined,
): AmountVerification {
  const combined = Array.isArray(userTexts) ? userTexts.join(" \n ") : userTexts;
  const candidates = extractAmountsFromText(combined);

  if (modelAmount === null || modelAmount === undefined || String(modelAmount).trim() === "") {
    return { ok: false, reason: "invalid_model_amount", candidates };
  }

  const modelCents = parseArgentineNumberToCents(String(modelAmount));
  if (!modelCents || modelCents <= 0n) {
    return { ok: false, reason: "invalid_model_amount", candidates };
  }

  if (candidates.length === 0) {
    return { ok: false, reason: "missing_in_text", candidates };
  }

  const matched = candidates.find((c) => c.cents === modelCents);
  if (!matched) {
    return { ok: false, reason: "mismatch", candidates };
  }

  return {
    ok: true,
    decimal: matched.decimal,
    cents: matched.cents,
    currency: matched.currency,
  };
}
