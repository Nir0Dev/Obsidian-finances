import { decimalToCents } from "../../lib/money.ts";
import { extractAmountsFromText, parseArgentineNumberToCents } from "./amounts.ts";

export type BalanceRow = {
  account_id: string;
  name: string;
  kind: string;
  currency_code: string;
  opening_balance: string;
  balance: string;
};

export type AggregateRow = {
  currency_code: string;
  group_key: string | null;
  group_label: string | null;
  movement_count: number;
  value: string;
};

export type MovementSummaryItem = {
  id: string;
  kind: string;
  amount: string;
  currency_code: string;
  category_name: string | null;
  account_name: string | null;
  note: string | null;
  occurred_at: string;
};

export type CardSummaryItem = {
  name: string;
  currency_code: string;
  debtCents: bigint;
  limitCents: bigint | null;
  availableCents: bigint | null;
  usedPercent: number | null;
  nextDueDate: string | null;
};

export type FixedExpenseSummaryItem = {
  name: string;
  amount: string;
  currency_code: string;
  due: string;
  overdueCount: number;
  paidThisMonth: boolean;
};

export type GoalSummaryItem = {
  name: string;
  amount: string;
  saved: string;
  currency_code: string;
  target_date: string | null;
};

export function formatChatMoney(cents: bigint, currency: string): string {
  const sign = cents < 0n ? "−" : "";
  const absolute = cents < 0n ? -cents : cents;
  const pesos = String(absolute / 100n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const fraction = absolute % 100n;
  const symbol = currency === "ARS" ? "$" : currency === "USD" ? "US$" : currency;
  return sign + symbol + " " + pesos + (fraction ? "," + String(fraction).padStart(2, "0") : "");
}

function fmtDecimal(decimal: string, currency: string): string {
  return formatChatMoney(decimalToCents(decimal), currency);
}

const conjunction = new Intl.ListFormat("es-AR");
const months = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

function calendarDay(value: string | Date): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
}

function shiftDay(day: string, days: number): string {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function monthName(day: string, now: Date): string {
  const [year, month] = day.split("-");
  return months[Number(month) - 1] + (year === calendarDay(now).slice(0, 4) ? "" : " de " + year);
}

function spokenDate(value: string, now: Date): string {
  const day = calendarDay(value);
  const today = calendarDay(now);
  if (day === today) return "hoy";
  if (day === shiftDay(today, -1)) return "ayer";
  return "el " + Number(day.slice(-2)) + " de " + monthName(day, now);
}

function variant<T>(requestId: string | undefined, choices: readonly T[]): T {
  let hash = 0;
  for (const char of requestId ?? "") hash = ((hash * 31) + char.charCodeAt(0)) >>> 0;
  return choices[hash % choices.length];
}

function movementCount(n: number): string {
  return n + (n === 1 ? " movimiento" : " movimientos");
}

export function formatBalancesReply(rows: BalanceRow[], filterAccount?: string | null, requestId?: string): string {
  if (rows.length === 0) {
    return filterAccount
      ? "No encontré ninguna cuenta que coincida con «" + filterAccount + "»."
      : "Todavía no tenés cuentas cargadas.";
  }

  if (rows.length === 1) {
    const row = rows[0];
    const amount = fmtDecimal(row.balance, row.currency_code);
    return variant(requestId, [
      "En " + row.name + " tenés un saldo de " + amount + ".",
      "Tu saldo en " + row.name + " es de " + amount + ".",
    ]);
  }

  const totals = new Map<string, bigint>();
  for (const row of rows) {
    if (row.kind !== "credit") totals.set(row.currency_code, (totals.get(row.currency_code) ?? 0n) + decimalToCents(row.balance));
  }
  const lines = ["Así están tus saldos hoy:", ...rows.map((row) =>
    "- " + row.name + (row.kind === "credit" ? " (tarjeta)" : "") + ": " + fmtDecimal(row.balance, row.currency_code),
  )];
  if (totals.size && !filterAccount) {
    const amounts = [...totals].sort(([a], [b]) => a.localeCompare(b)).map(([currency, cents]) => formatChatMoney(cents, currency));
    lines.push("Sin contar las tarjetas, tenés " + conjunction.format(amounts) + " en total.");
  }
  return lines.join("\n");
}

export type AggregateFilters = {
  categories?: string[];
  accounts?: string[];
  currency?: string | null;
  note?: string | null;
};

export type AggregateReplyOptions = {
  measure: string;
  kind: string;
  groupBy: string;
  periodLabel?: string | null;
  from?: string | null;
  to?: string | null;
  conceptLabel?: string | null;
  confirmedCount?: number | null;
  appliedFilters?: AggregateFilters | string[];
  now?: Date;
  requestId?: string;
};

function periodPhrase({ from, to, periodLabel }: AggregateReplyOptions, now: Date): string {
  const start = from?.slice(0, 10);
  const end = to?.slice(0, 10);
  if (start && end && start.endsWith("-01") && end.endsWith("-01") && shiftDay(end, -1).slice(0, 7) === start.slice(0, 7)) {
    return (start.slice(0, 7) === calendarDay(now).slice(0, 7) ? "en lo que va de " : "en ") + monthName(start, now);
  }
  if (start && end) return "desde " + spokenDate(start, now) + " hasta " + spokenDate(shiftDay(end, -1), now);
  if (start) return "desde " + spokenDate(start, now);
  if (end) return "hasta " + spokenDate(shiftDay(end, -1), now);
  return periodLabel ? "en " + periodLabel : "";
}

function currencyLabel(currency: string): string {
  return currency === "ARS" ? "pesos" : currency === "USD" ? "dólares" : currency;
}

export function formatAggregateReply(rows: AggregateRow[], options: AggregateReplyOptions): string {
  const now = options.now ?? new Date();
  const filters = options.appliedFilters;
  const legacy = Array.isArray(filters) ? filters : [];
  const structured = Array.isArray(filters) ? undefined : filters;
  const period = periodPhrase(options, now);
  // Replies open with the period, as people do: "En lo que va de diciembre gastaste…".
  const lead = (sentence: string) => {
    const text = period ? period + " " + sentence : sentence;
    return text[0].toUpperCase() + text.slice(1);
  };
  const scope = [
    structured?.categories?.length ? "en " + conjunction.format(structured.categories) : "",
    structured?.accounts?.length ? "con " + conjunction.format(structured.accounts) : "",
    // Amounts already show their currency; name it only when there is nothing to show.
    structured?.currency && !rows.length ? "en " + currencyLabel(structured.currency) : "",
    structured?.note ? "con «" + structured.note + "» en la nota" : "",
    options.conceptLabel ? "relacionados con «" + options.conceptLabel + "»" : "",
    ...legacy.map((filter) => filter.replace(/^categoría: /, "en ").replace(/^cuenta: /, "con ").replace(/^moneda: (.+)$/, (_, currency: string) => "en " + currencyLabel(currency)).replace(/^nota: /, "con nota ")),
  ].filter(Boolean).join(" ");
  const where = scope ? " " + scope : "";
  const isIncome = options.kind === "income";
  const kind = isIncome ? "ingresos" : "gastos";
  if (!rows.length) return lead("no tenés " + kind + " registrados" + where + ".");

  const confirmed = options.confirmedCount == null ? "" : "\nEl cálculo incluye " + movementCount(options.confirmedCount) + " que confirmaste en la búsqueda por significado.";
  const measure = options.measure;
  const amountWithCount = (row: AggregateRow) => fmtDecimal(row.value, row.currency_code) + " en " + movementCount(row.movement_count);
  const label = {
    cantidad: "la cantidad de " + kind,
    promedio: "el promedio de " + kind,
    maximo: isIncome ? "el ingreso más alto" : "el gasto más alto",
    minimo: isIncome ? "el ingreso más bajo" : "el gasto más bajo",
  }[measure] ?? "el total de " + kind;

  if (options.groupBy !== "ninguno") {
    const by = { dia: "por día", mes: "por mes", categoria: "por categoría", cuenta: "por cuenta" }[options.groupBy] ?? "por grupo";
    const lines = [label[0].toUpperCase() + label.slice(1) + where + (period ? " " + period : "") + ", " + by + ":"];
    for (const row of rows) {
      let group = row.group_label || row.group_key || "Sin asignar";
      if (options.groupBy === "dia" && /^\d{4}-\d{2}-\d{2}$/.test(group)) group = spokenDate(group, now);
      if (options.groupBy === "mes" && /^\d{4}-\d{2}$/.test(group)) group = monthName(group + "-01", now);
      const detail = measure === "cantidad" ? movementCount(row.movement_count) + " en " + currencyLabel(row.currency_code) : amountWithCount(row);
      lines.push("- " + group + ": " + detail);
    }
    return lines.join("\n") + confirmed;
  }

  if (measure === "cantidad") {
    const counts = rows.map((row) => row.movement_count + " " +
      (row.movement_count === 1 ? kind.slice(0, -1) : kind) + " en " + currencyLabel(row.currency_code));
    return lead("registraste " + conjunction.format(counts) + where + ".") + confirmed;
  }
  if (measure === "suma") {
    const current = period.startsWith("en lo que va");
    const verb = variant(options.requestId, isIncome
      ? ["recibiste", current ? "ya recibiste" : "tuviste ingresos por"]
      : ["gastaste", current ? "llevás gastados" : "tus gastos suman"]);
    const [first] = rows;
    return lead(rows.length === 1
      ? verb + " " + fmtDecimal(first.value, first.currency_code) + where + ", en " + movementCount(first.movement_count) + "."
      : verb + where + " " + conjunction.format(rows.map(amountWithCount)) + ".") + confirmed;
  }

  const amounts = conjunction.format(rows.map((row) => fmtDecimal(row.value, row.currency_code)));
  const count = rows.reduce((total, row) => total + row.movement_count, 0);
  return lead(label) + where + (rows.length === 1 ? " fue de " : " por moneda fue de ") +
    amounts + ". Para calcularlo tomé " + movementCount(count) + "." + confirmed;
}

export function formatSearchMovementsReply(
  items: MovementSummaryItem[],
  options: { query?: string | null; fallbackLexical?: boolean; now?: Date } = {},
): string {
  const warning = options.fallbackLexical ? "\nNo pude buscar por significado, así que busqué solo por palabras." : "";
  if (!items.length) {
    return (options.query
      ? "No encontré movimientos que coincidan con «" + options.query + "»."
      : "No encontré movimientos con esos filtros.") + warning;
  }
  const lines = ["Encontré " + movementCount(items.length) + ":"];
  for (const item of items.slice(0, 15)) {
    const sign = item.kind === "income" ? "+" : "−";
    const category = item.category_name ?? (item.kind === "income" ? "Ingreso" : "Gasto");
    const account = item.account_name ? " con " + item.account_name : ", sin cuenta";
    const note = item.note ? " («" + item.note + "»)" : "";
    lines.push("- " + spokenDate(item.occurred_at, options.now ?? new Date()) + ": " +
      sign + fmtDecimal(item.amount, item.currency_code) + " en " + category + account + note);
  }
  if (items.length > 15) lines.push("Quedaron " + movementCount(items.length - 15) + " más. Podés acotar la búsqueda por fecha o categoría.");
  return lines.join("\n") + warning;
}

export function formatCardsReply(cards: CardSummaryItem[], now = new Date()): string {
  if (!cards.length) return "Todavía no tenés tarjetas de crédito configuradas.";
  const debts = cards.filter((card) => card.debtCents > 0n).length;
  const heading = debts === cards.length ? "Tenés " + debts + " tarjetas con deuda:" : "Así están tus tarjetas:";
  return (cards.length > 1 ? [heading] : []).concat(cards.map((card) => {
    const amount = formatChatMoney(card.debtCents, card.currency_code);
    const debt = cards.length === 1
      ? "En " + card.name + (card.debtCents > 0n ? " debés " + amount + "." : " no tenés deuda.") : "- " + card.name + ": " + amount;
    const limit = card.limitCents !== null && card.availableCents !== null
      ? " Tenés " + formatChatMoney(card.availableCents, card.currency_code) + " disponibles de un límite de " +
        formatChatMoney(card.limitCents, card.currency_code) + " (" + (card.usedPercent ?? 0).toLocaleString("es-AR") + " % usado)."
      : "";
    const due = card.nextDueDate ? " Vence " + spokenDate(card.nextDueDate, now) + "." : "";
    return debt + (limit || due ? (cards.length > 1 ? "." : "") + limit + due : "");
  })).join("\n");
}

export function formatFixedExpensesReply(expenses: FixedExpenseSummaryItem[], now = new Date()): string {
  if (!expenses.length) return "No tenés gastos fijos cargados.";
  return ["Estos son tus gastos fijos:", ...expenses.map((expense) => {
    const status = expense.paidThisMonth
      ? "ya lo pagaste este mes."
      : expense.overdueCount
        ? "te " + (expense.overdueCount === 1 ? "queda 1 pago vencido." : "quedan " + expense.overdueCount + " pagos vencidos.")
        : "vence " + spokenDate(expense.due, now) + ".";
    return "- " + expense.name + ": " + fmtDecimal(expense.amount, expense.currency_code) + ", " + status;
  })].join("\n");
}

export function formatGoalsReply(goals: GoalSummaryItem[], query?: string | null, now = new Date()): string {
  if (!goals.length) return query
    ? "No encontré objetivos relacionados con «" + query + "»."
    : "Todavía no tenés objetivos de ahorro cargados.";
  return ["Así van tus objetivos de ahorro:", ...goals.map((goal) => {
    const saved = decimalToCents(goal.saved);
    const target = decimalToCents(goal.amount);
    const percent = target > 0n ? Number((saved * 1000n) / target) / 10 : 0;
    const date = goal.target_date ? " La meta es para " + spokenDate(goal.target_date, now) + "." : "";
    return "- " + goal.name + ": llevás " + formatChatMoney(saved, goal.currency_code) + " de " +
      formatChatMoney(target, goal.currency_code) + " (" + percent.toLocaleString("es-AR") + "%)." + date;
  })].join("\n");
}

type TransactionReply = {
  kind: "income" | "expense";
  amount: string;
  currency: string;
  accountName: string;
  usedDefaultAccount?: boolean;
  categoryName: string;
  dateISO: string;
  note: string | null;
  conversion?: {
    originalAmount: string;
    originalCurrency: string;
    rate: string;
    dollarType: string;
  } | null;
  now?: Date;
};

function transactionDetail(params: TransactionReply): string {
  const note = params.note ? " («" + params.note + "»)" : "";
  const rate = params.conversion
    ? " El importe original fue " + fmtDecimal(params.conversion.originalAmount, params.conversion.originalCurrency) +
      ", con la cotización Dólar " + params.conversion.dollarType + " a $ " +
      Number(params.conversion.rate).toLocaleString("es-AR", { maximumFractionDigits: 4 }) + "."
    : "";
  const date = spokenDate(params.dateISO, params.now ?? new Date());
  const when = date.startsWith("el ") ? date : "con fecha de " + date;
  const accountPart = params.usedDefaultAccount
    ? params.accountName + ", tu cuenta habitual"
    : params.accountName;
  return fmtDecimal(params.amount, params.currency) + " en " + params.categoryName + " con " +
    accountPart + ", " + when + note + "." + rate;
}

export function formatTransactionCreatedReply(params: TransactionReply & {
  alreadySaved?: boolean;
  operationWarning?: string | null;
  requestId?: string;
}): string {
  const label = params.kind === "income" ? "ingreso" : "gasto";
  const start = params.alreadySaved ? "Ya estaba registrado el " + label + " de " : variant(params.requestId, [
    "Listo, anoté " + (params.kind === "income" ? "un ingreso de " : ""),
    "Anoté el " + label + " de ",
    "Te quedó registrado el " + label + " de ",
  ]);
  return start + transactionDetail(params) + (params.operationWarning ? "\n" + params.operationWarning : "");
}

export function formatTransactionUpdatedReply(params: TransactionReply): string {
  return "Corregí el " + (params.kind === "income" ? "ingreso" : "gasto") + ". Quedó en " + transactionDetail(params);
}

export function formatTransactionDeletedReply(details?: {
  kind?: string;
  amount?: string;
  currency?: string;
  accountName?: string | null;
  note?: string | null;
}): string {
  if (!details?.amount || !details?.currency) return "Deshice el movimiento. El saldo de la cuenta quedó actualizado.";
  const label = details.kind === "income" ? "ingreso" : "gasto";
  const account = details.accountName ? " de " + details.accountName : "";
  const note = details.note ? " («" + details.note + "»)" : "";
  return "Deshice el " + label + " de " + fmtDecimal(details.amount, details.currency) + account + note +
    ". El saldo de la cuenta quedó actualizado.";
}

export type ConceptMovementItem = {
  amount: string;
  currency_code: string;
  category: string;
  note: string | null;
  occurred_at: string;
};

const NOTE_PREVIEW_MAX = 80;

export function formatConceptConfirmationReply(params: {
  concept: string;
  clear: ConceptMovementItem[];
  doubtful: ConceptMovementItem[];
  excludedByMemoryCount?: number;
  now: Date;
}): string {
  // Every movement is listed: a wrong match hidden behind examples would silently change the total.
  const line = (item: ConceptMovementItem) => {
    const text = item.note?.trim() ?? "";
    const note = text.length > NOTE_PREVIEW_MAX ? text.slice(0, NOTE_PREVIEW_MAX).trimEnd() + "…" : text;
    return "- " + spokenDate(item.occurred_at, params.now) + ": " + fmtDecimal(item.amount, item.currency_code) +
      " en " + item.category + (note ? " («" + note + "»)" : "");
  };
  const { clear, doubtful, excludedByMemoryCount = 0 } = params;
  const lines = [
    "Encontré " + movementCount(clear.length) + (clear.length === 1 ? " que podría" : " que podrían") +
      " corresponder a «" + params.concept + "»:",
    ...clear.map(line),
  ];
  if (doubtful.length) {
    lines.push(
      "",
      (doubtful.length === 1 ? "Dejé afuera 1 movimiento dudoso:" : "Dejé afuera " + doubtful.length + " movimientos dudosos:"),
      ...doubtful.map(line),
    );
  }
  if (excludedByMemoryCount > 0) {
    lines.push(
      "",
      (doubtful.length ? "También dejé afuera " : "Dejé afuera ") +
        (excludedByMemoryCount === 1
          ? "1 movimiento que ya habías descartado para este concepto."
          : excludedByMemoryCount + " movimientos que ya habías descartado para este concepto."),
    );
  }
  lines.push(
    "",
    (clear.length === 1 ? "¿Hago el cálculo con ese movimiento?" : "¿Hago el cálculo con esos " + clear.length + "?") +
      " Respondé «sí» para confirmar o «no» para cancelar." +
      (doubtful.length ? " Si los dudosos también van, respondé «incluir todos»." : ""),
  );
  return lines.join("\n");
}

const EXPLICIT_MONEY = /(?<![\p{L}\d])([+−-]?)\s*(US\s*\$|U\$[SD]|USD\b|ARS\b|\$)\s*([+−-]?)\s*(\d+(?:[.,]\d+)*)|(?<![\p{L}\d])([+−-]?)\s*(\d+(?:[.,]\d+)*)\s*(USD|ARS|pesos?|d[oó]lar(?:es)?)\b/giu;
const SPELLED_MONEY = /\b(?:un[ao]?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|veinte|treinta|cuarenta|cincuenta|cien(?:to)?)\s+(?:pesos?|d[oó]lar(?:es)?|USD|ARS)\b/iu;

const COUNT_OR_PERCENT = /\b(\d+(?:[.,]\d+)?)\s*(?:%|movimientos?|transacciones?|operaciones?|gastos?|ingresos?|tarjetas?|cuentas?|pagos?|objetivos?|elementos?|suscripciones?|meses?)(?=$|[^\p{L}\d])/giu;
const LIST_ORDINAL = /^\s*\d{1,2}\.\s+(?!\s*(?:pesos?|d[oó]lar(?:es)?|ARS|USD|mil|lucas?|palos?)\b)(?=\p{L})/gmu;
const HOURS_24_WINDOW = /\b24\s+(?:horas?|hs\.?)(?=$|[^\p{L}\d])/giu;
const AMBIGUOUS_SCALE = /^(?:\s*(?:mil(?:l[oó]n(?:es)?)?|bill[oó]n(?:es)?|lucas?|palos?|centavos?|k)\b|[ \u00a0\u202f]+\d{3}\b|[eE][+−-]?\d)/iu;
type MoneyReference = { cents: bigint | null; currency: "ARS" | "USD" };

function replaceExplicitMoney(
  text: string,
  replacement: (match: string, amount: MoneyReference) => string,
): string {
  return text.replace(EXPLICIT_MONEY, (match, signBefore, prefix, signAfter, prefixed, suffixSign, suffixed, suffix, offset: number) => {
    const raw = prefixed ?? suffixed;
    const sign = signBefore || signAfter || suffixSign;
    const label = prefix ?? suffix;
    const amount = /^0+(?:[.,]0{1,2})?$/.test(raw) ? 0n : parseArgentineNumberToCents(raw);
    const value = AMBIGUOUS_SCALE.test(text.slice(offset + match.length)) ? null : amount;
    const currency = /^(?:us|u\$|d[oó]lar)/i.test(label) ? "USD" : "ARS";
    return replacement(match, { cents: value !== null && /[-−]/.test(sign ?? "") ? -value : value, currency });
  });
}

export function formatModelMoney(text: string): string {
  return replaceExplicitMoney(text, (match, { cents, currency }) =>
    cents === null ? match : (match.match(/^\s*/u)?.[0] ?? "") + formatChatMoney(cents, currency));
}

function answerNumbers(text: string) {
  const money: MoneyReference[] = [];
  const withoutMoney = replaceExplicitMoney(text, (match, reference) => {
    money.push(reference);
    return " ".repeat(match.length);
  });
  const counts: bigint[] = [];
  const rest = withoutMoney
    .replace(LIST_ORDINAL, (match) => " ".repeat(match.length))
    .replace(HOURS_24_WINDOW, (match) => " ".repeat(match.length))
    .replace(COUNT_OR_PERCENT, (match, raw: string) => {
      const cents = raw === "0" ? 0n : parseArgentineNumberToCents(raw);
      if (cents === null) return match;
      counts.push(cents);
      return " ".repeat(match.length);
    });
  const plain: bigint[] = [];
  for (const candidate of extractAmountsFromText(rest)) {
    if (candidate.currency) money.push({ cents: candidate.cents, currency: candidate.currency });
    else plain.push(candidate.cents);
  }
  return { money, counts, plain, hasSpelledMoney: SPELLED_MONEY.test(rest) };
}

/** Check the sign, value and currency against the numeric results supplied to the model. */
export function verifyOpenAnswerNumbers(answerText: string, allowedDataText: string): boolean {
  const allowed = answerNumbers(allowedDataText);
  const answer = answerNumbers(answerText);
  if (answer.hasSpelledMoney) return false;
  const plain = new Set(allowed.plain);
  const counts = new Set([...allowed.counts, ...allowed.plain]);
  const monetary = new Set(allowed.money.filter(({ cents }) => cents !== null)
    .map(({ cents, currency }) => currency + ":" + cents));
  return answer.plain.every((cents) => plain.has(cents)) &&
    answer.counts.every((count) => counts.has(count)) &&
    answer.money.every(({ cents, currency }) => cents !== null && monetary.has(currency + ":" + cents));
}

const AFFIRMATIVE_MUTATION_PAST =
  /(?:^|[^a-z])(registre|guarde|anote|cargue|corregi|actualice|modifique|elimine|borre|deshice|anule)(?=$|[^a-z])/g;

const AFFIRMATIVE_MUTATION_COMPOUND =
  /(?:^|[^a-z])(quedo|quedaron|fue|fueron|esta|estan|he|ha|han|se)\s+(registrad[oa]s?|guardad[oa]s?|anotad[oa]s?|cargad[oa]s?|corregid[oa]s?|actualizad[oa]s?|modificad[oa]s?|eliminad[oa]s?|borrad[oa]s?|deshech[oa]s?|anulad[oa]s?|registro|guardo|anoto|cargo|corrigio|actualizo|modifico|elimino|borro|deshizo|anulo)(?=$|[^a-z])/g;

const NEGATION_BEFORE_VERB =
  /\b(?:no|nunca|tampoco|todavia\s+no|aun\s+no|sin)\s+(?:se\s+)?(?:(?:lo|la|los|las|te)\s+)?(?:(?:pude|pudimos|puedo|he|ha|han|fue|quedo)\s+)?$/;

const SUBJUNCTIVE_TRIGGER =
  /\b(?:queres|quieras|quiere|para|necesitas)\s+que\s+(?:(?:te|lo|la|los|las|me)\s+)?$/;

// "corregir o deshacer los que anoté": describes which movements can be changed, not a new operation.
const CAPABILITY_RELATIVE =
  /\b(?:corregir|deshacer|modificar|cambiar|borrar)(?:los|las)?\s[^.!?;:\n]*\bque\s+(?:(?:yo|te|ya)\s+)*$/;

const ACCENTED_MUTATION_PAST =
  /(?:registré|guardé|anoté|cargué|corregí|actualicé|modifiqué|eliminé|borré|anulé)/i;

function hasUnverifiedMutationClaim(replyText: string): boolean {
  const folded = replyText
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();

  for (const regex of [AFFIRMATIVE_MUTATION_PAST, AFFIRMATIVE_MUTATION_COMPOUND]) {
    regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(folded)) !== null) {
      const verbStart = match.index + (match[0].startsWith(match[1]) ? 0 : 1);
      // Look only inside the current sentence/clause before the matched verb.
      const before = folded.slice(Math.max(0, verbStart - 70), verbStart).split(/[.!?;:\n]/).pop() ?? "";
      if (NEGATION_BEFORE_VERB.test(before) || CAPABILITY_RELATIVE.test(before)) continue;
      if (
        regex === AFFIRMATIVE_MUTATION_PAST &&
        match[1] !== "deshice" &&
        match[1] !== "corregi" &&
        SUBJUNCTIVE_TRIGGER.test(before) &&
        !ACCENTED_MUTATION_PAST.test(replyText)
      ) {
        continue;
      }
      return true;
    }
  }
  return false;
}

/**
 * Guard for direct model responses when NO tool was executed:
 * prevents hallucinated mutation claims (with accent normalization and participles,
 * while allowing negations and questions) or invented monetary figures.
 */
export function verifyNoToolReply(replyText: string, userText: string): boolean {
  if (hasUnverifiedMutationClaim(replyText)) return false;
  return verifyOpenAnswerNumbers(replyText, userText);
}

/**
 * Prepares free model text for the plain-text chat: returns "" when the model leaked
 * internal tool-call markup, and removes Markdown marks the chat would show literally.
 */
export function cleanModelText(raw: string | null | undefined): string {
  const text = raw?.trim() ?? "";
  if (/<\s*\/?\s*(?:[|｜]|tool_calls?\b|invoke\b|function\b|parameter\b)/i.test(text)) return "";
  return text.replace(/\*\*|__|`/g, "").replace(/^#{1,6}\s+/gm, "").trim();
}
