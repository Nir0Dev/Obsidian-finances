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
  veintiun: 21,
  veintiuno: 21,
  veintidos: 22,
  veintitres: 23,
  veinticuatro: 24,
  veinticinco: 25,
  veintiseis: 26,
  veintisiete: 27,
  veintiocho: 28,
  veintinueve: 29,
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
  seiscientos: 600,
  setecientos: 700,
  ochocientos: 800,
  novecientos: 900,
};

const TENS_WORDS: Record<string, number> = {
  treinta: 30,
  cuarenta: 40,
  cincuenta: 50,
  sesenta: 60,
  setenta: 70,
  ochenta: 80,
  noventa: 90,
};

const UNIT_WORDS: Record<string, number> = {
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
};

function parseSpanishCentsWord(raw: string): number | null {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (cleaned in WORD_NUMBERS && WORD_NUMBERS[cleaned] >= 1 && WORD_NUMBERS[cleaned] <= 99) {
    return WORD_NUMBERS[cleaned];
  }
  const compound = /^([a-z]+)\s+y\s+([a-z]+)$/.exec(cleaned);
  if (compound) {
    const tens = TENS_WORDS[compound[1]];
    const unit = UNIT_WORDS[compound[2]];
    if (tens && unit) return tens + unit;
  }
  return null;
}

const PREPOSITION_AFTER_CENTS = /^(?:\s*$|\s*[.,;:!?)]|\s+(?:en|de|del|para|por|con|a|al|desde|hacia|sobre|sin)\b)/;

function parseCentsSuffix(
  afterText: string,
  hasPriorCurrency: boolean,
): { cents: bigint; consumedLen: number; currency: "ARS" | "USD" | null } | null {
  const curMatch = /^\s*(pesos?|ars|dolares?|dolar|usd|u\$s|us\$|u\$d|verdes?)\b/.exec(afterText);
  const offsetAfterCur = curMatch ? curMatch[0].length : 0;
  const currencyAfter: "ARS" | "USD" | null = curMatch
    ? /^(?:dolar|usd|u\$|us\$|verde)/.test(curMatch[1])
      ? "USD"
      : "ARS"
    : null;

  const conMatch = /^\s+con\s+/.exec(afterText.slice(offsetAfterCur));
  if (!conMatch) return null;

  const centsStart = offsetAfterCur + conMatch[0].length;
  const rest = afterText.slice(centsStart);

  // Case A1: Explicit numeric cents ("50 centavos", "5 centavos", "05 centavos")
  const explicitNum = /^(\d{1,2})\s+centavos?\b/.exec(rest);
  if (explicitNum) {
    const val = Number(explicitNum[1]);
    if (val >= 1 && val <= 99) {
      return {
        cents: BigInt(val),
        consumedLen: centsStart + explicitNum[0].length,
        currency: currencyAfter,
      };
    }
  }

  // Case A2: Explicit word cents ("cincuenta centavos", "treinta y cinco centavos")
  const explicitWord = /^([a-z]+(?:\s+y\s+[a-z]+)?)\s+centavos?\b/.exec(rest);
  if (explicitWord) {
    const val = parseSpanishCentsWord(explicitWord[1]);
    if (val !== null) {
      return {
        cents: BigInt(val),
        consumedLen: centsStart + explicitWord[0].length,
        currency: currencyAfter,
      };
    }
  }

  // Case B: Implicit cents without "centavos" — ONLY when a currency appeared before "con",
  // the cents are exactly 2 digits, and end/punctuation/preposition follows.
  if (hasPriorCurrency || currencyAfter !== null) {
    const implicitTwoDigits = /^(\d{2})(?=$|[\s.,;:!?)])/.exec(rest);
    if (implicitTwoDigits) {
      const val = Number(implicitTwoDigits[1]);
      const trailing = rest.slice(implicitTwoDigits[0].length);
      if (val >= 1 && val <= 99 && PREPOSITION_AFTER_CENTS.test(trailing)) {
        return {
          cents: BigInt(val),
          consumedLen: centsStart + implicitTwoDigits[0].length,
          currency: currencyAfter,
        };
      }
    }
  }

  return null;
}

/** Reads "tres mil quinientos", "treinta y cinco mil" or "mil doscientos cincuenta"; null when the words do not form one number. */
function parseNumberWords(words: string[]): number | null {
  let total = 0;
  let group = 0;
  let limit = 1000;
  let sawThousand = false;
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (word === "mil") {
      if (sawThousand) return null;
      total = (group || 1) * 1000;
      group = 0;
      limit = 1000;
      sawThousand = true;
    } else if (word === "y") {
      if (!(words[i - 1] in TENS_WORDS) || !(words[i + 1] in UNIT_WORDS)) return null;
    } else {
      const value = WORD_NUMBERS[word];
      if (!value || value >= limit) return null;
      if (limit === 10 && words[i - 1] !== "y") return null;
      group += value;
      // After "quinientos" only something below 100 fits; after "treinta", only "y" and a unit.
      limit = value >= 100 ? 100 : value in { 30: 1, 40: 1, 50: 1, 60: 1, 70: 1, 80: 1, 90: 1 } ? 10 : 0;
    }
  }
  return total + group;
}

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
    let totalCents = hasHalf ? baseCents + (mult * 100n) / 2n : baseCents;
    let finalEnd = end;
    const prefix = folded.slice(Math.max(0, start - 16), start) + " " + match[0].slice(0, match[0].indexOf(numStr));
    const suffix = folded.slice(end, end + 16);
    let currency = detectCurrencyNear(prefix, suffix);
    if (totalCents % 100n === 0n) {
      const centsSuffix = parseCentsSuffix(folded.slice(end), Boolean(currency) || /\$\s*$/.test(prefix));
      if (centsSuffix) {
        totalCents += centsSuffix.cents;
        finalEnd = end + centsSuffix.consumedLen;
        currency = currency ?? centsSuffix.currency;
      }
    }
    consumedRanges.push([start, finalEnd]);
    add(folded.slice(start, finalEnd).trim(), totalCents, currency);
  }

  // 2b. Whole numbers in words: "tres mil quinientos", "treinta y cinco mil", "quinientos pesos"
  const numberWord = `(?:${Object.keys(WORD_NUMBERS).join("|")}|mil)`;
  for (const match of folded.matchAll(new RegExp(`\\b${numberWord}(?:\\s+(?:y\\s+)?${numberWord})*\\b`, "g"))) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const after = folded.slice(end, end + 16);
    if (overlapsConsumed(start, end) || /[\d.,]\s*$/.test(folded.slice(0, start))) continue;
    if (/^\s+(?:k|lucas?|palos?|por\s+ciento|centavos?|y\s+medi[ao])\b/.test(after)) continue;
    const value = parseNumberWords(match[0].split(/\s+/));
    if (value === null) continue;
    let currency = detectCurrencyNear(folded.slice(Math.max(0, start - 16), start), after);
    if (value < 100 && !currency) continue;
    let cents = BigInt(value) * 100n;
    let finalEnd = end;
    const centsSuffix = parseCentsSuffix(folded.slice(end), Boolean(currency));
    if (centsSuffix) {
      cents += centsSuffix.cents;
      finalEnd = end + centsSuffix.consumedLen;
      currency = currency ?? centsSuffix.currency;
    }
    consumedRanges.push([start, finalEnd]);
    add(folded.slice(start, finalEnd).trim(), cents, currency);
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
    let totalCents = BigInt(wordVal) * mult * 100n + (hasHalf ? (mult * 100n) / 2n : 0n);
    let finalEnd = end;
    let currency = detectCurrencyNear(folded.slice(Math.max(0, start - 16), start), folded.slice(end, end + 16));
    if (totalCents % 100n === 0n) {
      const centsSuffix = parseCentsSuffix(folded.slice(end), Boolean(currency));
      if (centsSuffix) {
        totalCents += centsSuffix.cents;
        finalEnd = end + centsSuffix.consumedLen;
        currency = currency ?? centsSuffix.currency;
      }
    }
    consumedRanges.push([start, finalEnd]);
    add(folded.slice(start, finalEnd).trim(), totalCents, currency);
  }

  // 3b. Word number + currency + "con <cents>": e.g. "doce dolares con cincuenta centavos", "quinientos pesos con 50"
  const wordCurrencyRegex = new RegExp(
    `\\b(${wordKeys})(?=\\s+(?:pesos?|ars|dolares?|dolar|usd|verdes?)\\s+con\\s+)`,
    "gi",
  );
  for (const match of folded.matchAll(wordCurrencyRegex)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (overlapsConsumed(start, end)) continue;
    const wordVal = WORD_NUMBERS[match[1].toLowerCase()];
    if (!wordVal) continue;
    const centsSuffix = parseCentsSuffix(folded.slice(end), false);
    if (!centsSuffix) continue;
    const finalEnd = end + centsSuffix.consumedLen;
    consumedRanges.push([start, finalEnd]);
    add(folded.slice(start, finalEnd).trim(), BigInt(wordVal) * 100n + centsSuffix.cents, centsSuffix.currency);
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
    let currency = detectCurrencyNear(prefix, suffix);
    const hasCurrencySign = /\$\s*$/.test(prefix);

    let cents = parseArgentineNumberToCents(rawNum);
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

    let rawMatched = rawNum;
    if (cents % 100n === 0n) {
      const centsSuffix = parseCentsSuffix(folded.slice(matchEnd), Boolean(currency || hasCurrencySign));
      if (centsSuffix) {
        cents += centsSuffix.cents;
        const finalEnd = matchEnd + centsSuffix.consumedLen;
        consumedRanges.push([matchStart, finalEnd]);
        currency = currency ?? centsSuffix.currency;
        rawMatched = folded.slice(matchStart, finalEnd).trim();
      }
    }

    add(rawMatched, cents, currency);
  }

  return results;
}

export type RemainingBalance = {
  decimal: string;
  cents: bigint;
  currency: "ARS" | "USD" | null;
  /** The message without that figure: any amount left there is the movement's own. */
  rest: string;
};

/**
 * Finds the balance left in the account, as in "me quedaron 4.519,19" or "queda el saldo en 4.500".
 * "La cena quedó en 5000" is a price and does not count.
 */
export function readRemainingBalance(text: string): RemainingBalance | null {
  const folded = stripAccents(text);
  const marker =
    /\bqued\w*\s+(?:(?:el|un|con|de|como|mi)\s+)*saldo\b|\bsaldo\b[^.;,]{0,40}?\bqued\w*|\b(?:me|nos)\s+qued(?:o|aron|a|an)\b(?!\s+(?:en|por|a|debiendo|faltando)\b)/.exec(folded);
  if (!marker) return null;
  const from = marker.index + marker[0].length;
  const after = folded.slice(from);
  const found = extractAmountsFromText(after)
    .map((candidate) => ({ candidate, at: after.indexOf(candidate.raw) }))
    .filter((item) => item.at >= 0)
    .sort((a, b) => a.at - b.at)[0];
  if (!found || /^\s*(?:cuotas?|dias?|meses)\b/.test(after.slice(found.at + found.candidate.raw.length))) return null;
  const { decimal, cents, currency, raw } = found.candidate;
  const start = from + found.at;
  return { decimal, cents, currency, rest: `${folded.slice(0, start)} ${folded.slice(start + raw.length)}` };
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
