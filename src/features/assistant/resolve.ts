import type { SupabaseClient } from "@supabase/supabase-js";
import type { Account } from "../accounts/accounts.ts";
import type { Category, CategoryKind } from "../categories/categories.ts";
import { localDay } from "../planning/planning.ts";

export function foldText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const ACCOUNT_ALIASES: Record<string, string[]> = {
  "mercado pago": ["mp", "mercadopago", "mercado pago"],
  "efectivo": ["efectivo", "cash", "plata en mano", "billetes"],
  "banco galicia": ["galicia"],
  "banco nacion": ["bna", "nacion", "banco nacion"],
  "banco provincia": ["bapro", "provincia", "cuenta dni"],
  "santander": ["santander", "rio"],
  "bbva": ["bbva", "frances"],
  "brubank": ["brubank", "bru"],
  "uala": ["uala"],
  "naranja x": ["naranja", "naranjax", "nx"],
  "lemon": ["lemon", "lemon cash"],
  "belo": ["belo"],
  "prex": ["prex"],
  "astropay": ["astropay", "astro"],
  "paypal": ["paypal"],
  "wise": ["wise"],
};

function aliasesForAccount(accountName: string): string[] {
  const folded = foldText(accountName);
  const aliases = new Set<string>([folded]);
  // Also add individual distinctive words (length >= 4) excluding generic words like "banco", "cuenta", "tarjeta", "ars", "usd".
  const generic = new Set(["banco", "cuenta", "tarjeta", "caja", "ahorro", "pesos", "dolares", "ars", "usd", "principal", "personal"]);
  for (const word of folded.split(/[^a-z0-9]+/)) {
    if (word.length >= 4 && !generic.has(word)) {
      aliases.add(word);
    }
  }
  for (const [key, list] of Object.entries(ACCOUNT_ALIASES)) {
    // "NaranjaX" and "Naranja X" are the same brand.
    if (folded.includes(key) || (key.includes(" ") && folded.replaceAll(" ", "").includes(key.replaceAll(" ", "")))) {
      for (const alias of list) aliases.add(alias);
    }
  }
  return [...aliases];
}

export function containsWholePhrase(haystack: string, phrase: string): boolean {
  if (!phrase) return false;
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(haystack);
}

/** Removes from an already folded text every name or alias of the given accounts, longest first. */
export function stripAccountNames(foldedText: string, accounts: Account[]): string {
  const names = [...new Set(accounts.flatMap((a) => aliasesForAccount(a.name)))].sort((a, b) => b.length - a.length);
  let rest = foldedText;
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    rest = rest.replace(new RegExp(`(^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, "g"), "$1 ");
  }
  return rest;
}

/**
 * Checks whether the user text explicitly mentions a known wallet/bank alias (e.g. "Ualá", "Galicia")
 * or a "cuenta <nombre>" phrase that did not resolve to any existing account.
 * Used to ensure default_account NEVER overrides an explicit unknown account.
 */
export function mentionsUnmatchedAccount(userText: string): boolean {
  const folded = foldText(userText);
  if (!folded) return false;
  for (const [key, list] of Object.entries(ACCOUNT_ALIASES)) {
    if (containsWholePhrase(folded, key)) return true;
    for (const alias of list) {
      if (containsWholePhrase(folded, alias)) return true;
    }
  }
  if (/\b(?:con|desde|en)\s+(?:(?:la|el|mi|una)\s+)?(?:cuenta|tarjeta|banco|billetera|visa|master(?:card)?|amex|credito|debito)\b/.test(folded)) {
    return true;
  }
  // "con Macro", "desde Personal Pay": a capitalised name could be an account, so asking is safer.
  return /(?:^|\s)(?:con|desde)\s+(?:(?:la|el|mi)\s+)?\p{Lu}/u.test(userText);
}

/** Sounds written differently by voice dictation: "ARC" and "ARQ", "Velo" and "Belo". */
function phonetic(folded: string): string {
  return folded
    .replace(/qu(?=[ei])|q/g, "k")
    .replace(/c(?=[ei])|z/g, "s")
    .replace(/c(?!h)/g, "k")
    .replace(/v/g, "b")
    .replace(/(^|[^cs])h/g, "$1");
}

/** An account that only sounds like the text counts when the sentence places it as an account. */
function soundsLikeNamed(foldedText: string, account: Account): boolean {
  const name = phonetic(foldText(account.name)).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (name.length < 3) return false;
  return new RegExp(
    `(?:\\b(?:kon|desde|kuenta(?: de)?) ${name}(?=$|[^a-z0-9]))|(?:(?:^|[^a-z0-9])${name} \\(?(?:en )?(?:usd|dolar(?:es)?|ars|pesos?)\\b)`,
  ).test(phonetic(foldedText));
}

/** Currency attached to the account itself, as in "ARQ usd" or "la cuenta en dólares"; not the one of the amount. */
export function currencyOfNamedAccount(foldedText: string, candidates: Account[]): "ARS" | "USD" | null {
  const names = [...new Set(candidates.flatMap((a) => aliasesForAccount(a.name)))]
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .sort((a, b) => b.length - a.length);
  const match = new RegExp(
    `(?:(?:^|[^a-z0-9])(?:${names.join("|")})|\\bcuenta)\\s*\\(?(?:(?:en|de)\\s+)?(usd|u\\$s|us\\$|dolar(?:es)?|ars|pesos?)(?=$|[^a-z0-9])`,
  ).exec(foldedText);
  if (!match) return null;
  return /^(?:ars|peso)/.test(match[1]) ? "ARS" : "USD";
}

export type AccountResolution =
  | { status: "resolved"; account: Account }
  | { status: "missing"; accounts: Account[] }
  | { status: "ambiguous"; candidates: Account[] };

/**
 * Resolves an account ONLY if the user actually mentioned it in their own message(s).
 * Never guesses an account when the user didn't name one.
 */
export function resolveAccount(
  userTexts: string[],
  accounts: Account[],
  modelHint?: string | null,
  preferredCurrency?: "ARS" | "USD" | null,
): AccountResolution {
  if (accounts.length === 0) {
    return { status: "missing", accounts: [] };
  }

  const foldedUserText = foldText(userTexts.join(" "));
  if (!foldedUserText) {
    return { status: "missing", accounts };
  }

  // Step 1: exact full-name matches in user's own text.
  const named = accounts.filter((acc) => containsWholePhrase(foldedUserText, foldText(acc.name)));
  // "NaranjaX Master" also contains "NaranjaX": the longer name is the one the user meant.
  const exactMatches = named.filter(
    (acc) =>
      !named.some(
        (other) =>
          foldText(other.name) !== foldText(acc.name) && containsWholePhrase(foldText(other.name), foldText(acc.name)),
      ),
  );
  if (exactMatches.length === 1) {
    return { status: "resolved", account: exactMatches[0] };
  }
  if (exactMatches.length > 1) {
    // Check if currency disambiguates (e.g. "Brubank" ARS vs "Brubank" USD when user said "USD").
    // In "72104 pesos en ARQ usd" the account is the one in dollars, whatever the amount's currency.
    const currency = currencyOfNamedAccount(foldedUserText, exactMatches) ?? preferredCurrency;
    if (currency) {
      const byCurrency = exactMatches.filter((a) => a.currency_code === currency);
      if (byCurrency.length === 1) return { status: "resolved", account: byCurrency[0] };
    }
    return { status: "ambiguous", candidates: exactMatches };
  }

  // Step 2: alias / distinctive-word matches in user's own text.
  let byAlias = accounts.filter((acc) =>
    aliasesForAccount(acc.name).some((alias) => containsWholePhrase(foldedUserText, alias)),
  );
  const heard = byAlias.length === 0;
  if (heard) byAlias = accounts.filter((acc) => soundsLikeNamed(foldedUserText, acc));
  // "naranja master" names one more word of "NaranjaX Master" than of "NaranjaX".
  const namedWords = (acc: Account) =>
    foldText(acc.name).split(/[^a-z0-9]+/).filter((word) => word.length >= 3 && containsWholePhrase(foldedUserText, word)).length;
  const mostWords = Math.max(0, ...byAlias.map(namedWords));
  const aliasMatches = byAlias.filter((acc) => namedWords(acc) === mostWords);

  if (aliasMatches.length === 1) {
    return { status: "resolved", account: aliasMatches[0] };
  }

  if (aliasMatches.length > 1) {
    // If modelHint matches one of the aliasMatches AND that hint's currency or distinguishing word is in user text
    const namedCurrency = heard
      ? currencyOfNamedAccount(
          phonetic(foldedUserText),
          aliasMatches.map((a) => ({ ...a, name: phonetic(foldText(a.name)) })),
        )
      : currencyOfNamedAccount(foldedUserText, aliasMatches);
    const currency = namedCurrency ?? preferredCurrency;
    if (currency) {
      const byCurrency = aliasMatches.filter((a) => a.currency_code === currency);
      if (byCurrency.length === 1) return { status: "resolved", account: byCurrency[0] };
    }
    if (modelHint) {
      const foldedHint = foldText(modelHint);
      const hintExact = aliasMatches.filter((a) => foldText(a.name) === foldedHint);
      // Only accept hint if the distinguishing word of that account is in user text
      if (hintExact.length === 1 && containsWholePhrase(foldedUserText, foldText(hintExact[0].name))) {
        return { status: "resolved", account: hintExact[0] };
      }
    }
    return { status: "ambiguous", candidates: aliasMatches };
  }

  return { status: "missing", accounts };
}

export type CategoryResolution =
  | { status: "resolved"; category: Category }
  | { status: "missing"; categories: Category[] };

const CATEGORY_KEYWORDS: Record<string, string[]> = {
  comida: ["cafe", "almuerzo", "cena", "desayuno", "merienda", "restaurant", "restaurante", "pizza", "empanadas", "hamburguesa", "delivery", "rappi", "pedidosya", "medialunas", "panaderia", "helado", "bar", "birra", "cerveza"],
  supermercado: ["super", "supermercado", "verduleria", "carniceria", "almacen", "dia", "coto", "carrefour", "jumbo", "disco", "chango", "compras del super"],
  transporte: ["subte", "colectivo", "bondi", "tren", "uber", "cabify", "didi", "taxi", "nafta", "combustible", "peaje", "estacionamiento", "sube"],
  salud: ["farmacia", "medico", "dentista", "obra social", "prepaga", "remedios", "medicamentos", "clinica", "turno medico"],
  servicios: ["luz", "gas", "agua", "internet", "celular", "telefono", "fibertel", "personal", "movistar", "claro", "edenor", "edesur", "metrogas", "aysa", "expensas"],
  vivienda: ["alquiler", "expensas", "inmobiliaria", "departamento", "casa"],
  entretenimiento: ["cine", "recital", "teatro", "juego", "steam", "playstation", "salida", "boliche", "entradas"],
  suscripciones: ["netflix", "spotify", "youtube", "disney", "hbo", "max", "prime", "icloud", "chatgpt", "suscripcion"],
  ropa: ["ropa", "zapatillas", "remera", "pantalon", "campera", "indumentaria", "zapatos"],
  educacion: ["curso", "facultad", "universidad", "libro", "libros", "cuota colegio", "clases"],
  sueldo: ["sueldo", "salario", "aguinaldo", "haberes", "nomina"],
  freelance: ["freelance", "cliente", "factura", "proyecto", "honorarios", "consultoria"],
};

export type CategoryRuleHint = {
  merchant_key: string;
  kind: CategoryKind;
  category_id: string;
};

export function resolveCategory(
  kind: CategoryKind,
  categories: Category[],
  modelCategoryName?: string | null,
  noteOrText?: string | null,
  similarCategoryId?: string | null,
  categoryRules?: CategoryRuleHint[] | null,
  userMessageText?: string | null,
): CategoryResolution {
  const valid = categories.filter((c) => c.kind === kind);
  if (valid.length === 0) return { status: "missing", categories: [] };

  // 1. Remembered category rule by merchant (longest merchant wins), unless the user names a category.
  if (categoryRules?.length) {
    const haystacks = [noteOrText, userMessageText].filter((s): s is string => Boolean(s?.trim())).map(foldText);
    const rule = categoryRules
      .filter((r) => r.kind === kind && haystacks.some((h) => containsWholePhrase(h, r.merchant_key)))
      .sort((a, b) => b.merchant_key.length - a.merchant_key.length)[0];
    const remembered = rule && valid.find((c) => c.id === rule.category_id);
    if (remembered) {
      // Drop the merchant first, so a shop called like a category does not count as naming it.
      const message = foldText(userMessageText ?? "").replaceAll(rule.merchant_key, " ");
      const named = valid
        .filter((c) => containsWholePhrase(message, foldText(c.name)))
        .sort((a, b) => b.name.length - a.name.length)[0];
      return { status: "resolved", category: named ?? remembered };
    }
  }

  // 2. Exact or normalized match on model's chosen category name.
  if (modelCategoryName) {
    const foldedHint = foldText(modelCategoryName);
    const exact = valid.find((c) => foldText(c.name) === foldedHint);
    if (exact) return { status: "resolved", category: exact };
    const partial = valid.find((c) => foldText(c.name).includes(foldedHint) || foldedHint.includes(foldText(c.name)));
    if (partial) return { status: "resolved", category: partial };
  }

  // 3. Similar historical movement category if valid for this kind.
  if (similarCategoryId) {
    const similar = valid.find((c) => c.id === similarCategoryId);
    if (similar) return { status: "resolved", category: similar };
  }

  // 4. Keyword match on note / user text.
  if (noteOrText) {
    const foldedText = foldText(noteOrText);
    for (const category of valid) {
      if (containsWholePhrase(foldedText, foldText(category.name))) {
        return { status: "resolved", category };
      }
    }
    for (const [group, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
      if (keywords.some((kw) => containsWholePhrase(foldedText, kw))) {
        const matched = valid.find((c) => foldText(c.name).includes(group));
        if (matched) return { status: "resolved", category: matched };
      }
    }
  }

  // 5. Fallback to "Otros" / "Otros gastos" / "Otros ingresos" if present.
  const fallback = valid.find((c) => foldText(c.name).startsWith("otro"));
  if (fallback) return { status: "resolved", category: fallback };

  return { status: "missing", categories: valid };
}

export type StrictDateResolution =
  | { ok: true; dateISO: string }
  | { ok: false; raw: string };

export function parseStrictDateISO(rawDate: string | null | undefined, now: Date): StrictDateResolution {
  const today = localDay(now);
  if (!rawDate || !rawDate.trim()) return { ok: true, dateISO: today };
  const folded = foldText(rawDate);
  if (folded === "hoy") return { ok: true, dateISO: today };
  if (folded === "ayer") {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    return { ok: true, dateISO: d.toISOString().slice(0, 10) };
  }
  if (folded === "anteayer") {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 2);
    return { ok: true, dateISO: d.toISOString().slice(0, 10) };
  }

  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(folded)) {
    const parsed = new Date(`${folded}T12:00:00Z`);
    if (Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === folded) {
      return { ok: true, dateISO: folded };
    }
    return { ok: false, raw: rawDate };
  }

  // DD/MM/YYYY or DD/MM
  const dmy = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(folded);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = dmy[3] ? (dmy[3].length === 2 ? 2000 + Number(dmy[3]) : Number(dmy[3])) : Number(today.slice(0, 4));
    const candidate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const parsed = new Date(`${candidate}T12:00:00Z`);
    if (Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === candidate) {
      return { ok: true, dateISO: candidate };
    }
    return { ok: false, raw: rawDate };
  }

  return { ok: false, raw: rawDate };
}

export function resolveDateISO(rawDate: string | null | undefined, now: Date): string {
  const res = parseStrictDateISO(rawDate, now);
  return res.ok ? res.dateISO : localDay(now);
}

export function isWithin24Hours(createdAtIso: string, now: Date): boolean {
  const createdMs = Date.parse(createdAtIso);
  if (!Number.isFinite(createdMs)) return false;
  const diffMs = now.getTime() - createdMs;
  return diffMs >= 0 && diffMs <= 24 * 60 * 60 * 1000;
}

export async function findPotentialDuplicate(
  client: SupabaseClient,
  userId: string,
  params: { kind: CategoryKind; amount: string; accountId: string; dateISO: string },
): Promise<{ id: string; note: string | null; occurred_at: string } | null> {
  const from = `${params.dateISO}T00:00:00-03:00`;
  const nextDate = new Date(`${params.dateISO}T12:00:00Z`);
  nextDate.setUTCDate(nextDate.getUTCDate() + 1);
  const to = `${nextDate.toISOString().slice(0, 10)}T00:00:00-03:00`;

  const { data, error } = await client
    .from("transactions")
    .select("id,note,occurred_at")
    .eq("user_id", userId)
    .eq("kind", params.kind)
    .eq("account_id", params.accountId)
    .eq("amount", params.amount)
    .gte("occurred_at", from)
    .lt("occurred_at", to)
    .limit(1);

  if (error || !data || data.length === 0) return null;
  return data[0] as { id: string; note: string | null; occurred_at: string };
}
