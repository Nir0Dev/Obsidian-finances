import { decimalToCents, formatMoney } from "../../lib/money.ts";
import { extractAmountsFromText } from "./amounts.ts";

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

function fmtDecimal(decimal: string, currency: string): string {
  return formatMoney(decimalToCents(decimal), currency);
}

function fmtShortDate(iso: string | Date): string {
  const str = iso instanceof Date ? iso.toISOString() : String(iso);
  const datePart = str.slice(0, 10);
  const [y, m, d] = datePart.split("-");
  return d && m && y ? `${d}/${m}/${y}` : str;
}

export function formatBalancesReply(rows: BalanceRow[], filterAccount?: string | null): string {
  if (rows.length === 0) {
    return filterAccount
      ? `No encontré ninguna cuenta que coincida con «${filterAccount}».`
      : "Todavía no tenés cuentas cargadas.";
  }

  const nonCredit = rows.filter((r) => r.kind !== "credit");
  const totalsByCurrency = new Map<string, bigint>();
  for (const row of nonCredit) {
    const prev = totalsByCurrency.get(row.currency_code) ?? 0n;
    totalsByCurrency.set(row.currency_code, prev + decimalToCents(row.balance));
  }

  const lines: string[] = [];
  if (rows.length === 1) {
    const r = rows[0];
    return `El saldo de ${r.name} es ${fmtDecimal(r.balance, r.currency_code)}.`;
  }

  lines.push("Tus saldos actuales:");
  for (const r of rows) {
    const tag = r.kind === "credit" ? " (tarjeta)" : "";
    lines.push(`- ${r.name}${tag}: ${fmtDecimal(r.balance, r.currency_code)}`);
  }

  if (totalsByCurrency.size > 0 && !filterAccount) {
    const totals = [...totalsByCurrency.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([cur, cents]) => formatMoney(cents, cur))
      .join(" · ");
    lines.push(`Total disponible (sin tarjetas): ${totals}.`);
  }

  return lines.join("\n");
}

const MEASURE_LABELS: Record<string, string> = {
  suma: "Total",
  promedio: "Promedio",
  cantidad: "Cantidad",
  maximo: "Máximo",
  minimo: "Mínimo",
};

export function formatAggregateReply(
  rows: AggregateRow[],
  options: {
    measure: string;
    kind: string;
    groupBy: string;
    periodLabel?: string | null;
    conceptLabel?: string | null;
    confirmedCount?: number | null;
    appliedFilters?: string[];
  },
): string {
  const filterList = [
    ...(options.appliedFilters ?? []),
    ...(options.periodLabel ? [`período: ${options.periodLabel}`] : []),
  ];
  const filtersPart = filterList.length > 0 ? ` [${filterList.join(" · ")}]` : "";

  if (rows.length === 0) {
    return `No encontré movimientos para calcular${filtersPart}.`;
  }

  const measureLabel = MEASURE_LABELS[options.measure] ?? "Resultado";
  const kindLabel = options.kind === "income" ? "ingresos" : "gastos";
  const conceptPart = options.conceptLabel ? ` para «${options.conceptLabel}»` : "";

  if (options.groupBy === "ninguno") {
    const parts = rows.map((row) => {
      if (options.measure === "cantidad") {
        return `${row.movement_count} movimientos en ${row.currency_code}`;
      }
      return `${fmtDecimal(row.value, row.currency_code)} (${row.movement_count} mov.)`;
    });
    const base = `${measureLabel} de ${kindLabel}${conceptPart}${filtersPart}: ${parts.join(" · ")}.`;
    if (options.confirmedCount != null) {
      return `${base}\nIncluyó ${options.confirmedCount} movimientos confirmados por búsqueda semántica.`;
    }
    return base;
  }

  const lines = [`${measureLabel} de ${kindLabel}${conceptPart}${filtersPart}:`];
  const byCurrency = new Map<string, AggregateRow[]>();
  for (const row of rows) {
    const list = byCurrency.get(row.currency_code) ?? [];
    list.push(row);
    byCurrency.set(row.currency_code, list);
  }
  for (const [currency, list] of [...byCurrency.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (byCurrency.size > 1) lines.push(`${currency}:`);
    for (const row of list) {
      const label = row.group_label || row.group_key || "Sin asignar";
      const val =
        options.measure === "cantidad"
          ? `${row.movement_count} movimientos`
          : `${fmtDecimal(row.value, currency)} (${row.movement_count} mov.)`;
      lines.push(`- ${label}: ${val}`);
    }
  }
  if (options.confirmedCount != null) {
    lines.push(`Incluyó ${options.confirmedCount} movimientos confirmados por búsqueda semántica.`);
  }
  return lines.join("\n");
}

export function formatSearchMovementsReply(
  items: MovementSummaryItem[],
  options: { query?: string | null; fallbackLexical?: boolean } = {},
): string {
  if (items.length === 0) {
    return options.query
      ? `No encontré movimientos que coincidan con «${options.query}».`
      : "No encontré movimientos con esos filtros.";
  }
  const lines = [`Encontré ${items.length} movimiento${items.length === 1 ? "" : "s"}:`];
  for (const item of items.slice(0, 15)) {
    const sign = item.kind === "income" ? "+" : "−";
    const cat = item.category_name ?? (item.kind === "income" ? "Ingreso" : "Gasto");
    const acc = item.account_name ?? "Sin método";
    const note = item.note ? ` · ${item.note}` : "";
    lines.push(`- ${fmtShortDate(item.occurred_at)} · ${sign}${fmtDecimal(item.amount, item.currency_code)} · ${cat} (${acc})${note}`);
  }
  if (items.length > 15) {
    lines.push(`…y ${items.length - 15} más. Acotá por fecha o categoría si querés ver el resto.`);
  }
  if (options.fallbackLexical) {
    lines.push("Aviso: la búsqueda por significado no estuvo disponible, así que busqué solo por palabras.");
  }
  return lines.join("\n");
}

export function formatCardsReply(cards: CardSummaryItem[]): string {
  if (cards.length === 0) return "No tenés tarjetas de crédito configuradas.";
  const lines = ["Estado de tus tarjetas de crédito:"];
  for (const c of cards) {
    const debt = formatMoney(c.debtCents, c.currency_code);
    const limitPart =
      c.limitCents !== null && c.availableCents !== null
        ? ` · Disponible: ${formatMoney(c.availableCents, c.currency_code)} de ${formatMoney(c.limitCents, c.currency_code)} (${c.usedPercent ?? 0}%)`
        : "";
    const duePart = c.nextDueDate ? ` · Próximo vencimiento: ${fmtShortDate(c.nextDueDate)}` : "";
    lines.push(`- ${c.name}: deuda ${debt}${limitPart}${duePart}`);
  }
  return lines.join("\n");
}

export function formatFixedExpensesReply(expenses: FixedExpenseSummaryItem[]): string {
  if (expenses.length === 0) return "No tenés gastos fijos cargados.";
  const lines = ["Tus próximos vencimientos:"];
  for (const e of expenses) {
    const status = e.paidThisMonth
      ? "pagado este mes"
      : e.overdueCount > 0
        ? `vencido (${e.overdueCount} pendiente${e.overdueCount === 1 ? "" : "s"})`
        : `vence el ${fmtShortDate(e.due)}`;
    lines.push(`- ${e.name}: ${fmtDecimal(e.amount, e.currency_code)} · ${status}`);
  }
  return lines.join("\n");
}

export function formatGoalsReply(goals: GoalSummaryItem[], query?: string | null): string {
  if (goals.length === 0) {
    return query
      ? `No encontré objetivos relacionados con «${query}».`
      : "Todavía no tenés objetivos de ahorro cargados.";
  }
  const lines = ["Tus objetivos de ahorro:"];
  for (const g of goals) {
    const saved = decimalToCents(g.saved);
    const target = decimalToCents(g.amount);
    const pct = target > 0n ? Number((saved * 1000n) / target) / 10 : 0;
    const datePart = g.target_date ? ` · Meta: ${fmtShortDate(g.target_date)}` : "";
    lines.push(`- ${g.name}: ${formatMoney(saved, g.currency_code)} de ${formatMoney(target, g.currency_code)} (${pct}%)${datePart}`);
  }
  return lines.join("\n");
}

export function formatTransactionCreatedReply(params: {
  kind: "income" | "expense";
  amount: string;
  currency: string;
  accountName: string;
  categoryName: string;
  dateISO: string;
  note: string | null;
  alreadySaved?: boolean;
  conversion?: {
    originalAmount: string;
    originalCurrency: string;
    rate: string;
    dollarType: string;
  } | null;
  operationWarning?: string | null;
}): string {
  const verb = params.alreadySaved ? "Ya estaba registrado el" : "Registré el";
  const label = params.kind === "income" ? "ingreso" : "gasto";
  const notePart = params.note ? ` («${params.note}»)` : "";
  const convPart = params.conversion
    ? ` (original: ${fmtDecimal(params.conversion.originalAmount, params.conversion.originalCurrency)}, cotización Dólar ${params.conversion.dollarType} a ARS ${Number(params.conversion.rate).toLocaleString("es-AR", { maximumFractionDigits: 4 })})`
    : "";
  const base = `${verb} ${label} de ${fmtDecimal(params.amount, params.currency)}${convPart} en ${params.accountName}, categoría ${params.categoryName}, fecha ${fmtShortDate(params.dateISO)}${notePart}.`;
  return params.operationWarning ? `${base}\n${params.operationWarning}` : base;
}

export function formatTransactionUpdatedReply(params: {
  kind: "income" | "expense";
  amount: string;
  currency: string;
  accountName: string;
  categoryName: string;
  dateISO: string;
  note: string | null;
  conversion?: {
    originalAmount: string;
    originalCurrency: string;
    rate: string;
    dollarType: string;
  } | null;
}): string {
  const label = params.kind === "income" ? "ingreso" : "gasto";
  const notePart = params.note ? ` («${params.note}»)` : "";
  const convPart = params.conversion
    ? ` (original: ${fmtDecimal(params.conversion.originalAmount, params.conversion.originalCurrency)}, cotización Dólar ${params.conversion.dollarType} a ARS ${Number(params.conversion.rate).toLocaleString("es-AR", { maximumFractionDigits: 4 })})`
    : "";
  return `Corregí el ${label}: quedó en ${fmtDecimal(params.amount, params.currency)}${convPart} en ${params.accountName}, categoría ${params.categoryName}, fecha ${fmtShortDate(params.dateISO)}${notePart}.`;
}

export function formatTransactionDeletedReply(details?: {
  kind?: string;
  amount?: string;
  currency?: string;
  accountName?: string | null;
  note?: string | null;
}): string {
  if (!details?.amount || !details?.currency) {
    return "Deshice el movimiento y se restauró el saldo de la cuenta.";
  }
  const label = details.kind === "income" ? "ingreso" : "gasto";
  const accPart = details.accountName ? ` en ${details.accountName}` : "";
  const notePart = details.note ? ` («${details.note}»)` : "";
  return `Deshice el ${label} de ${fmtDecimal(details.amount, details.currency)}${accPart}${notePart} y se restauró el saldo de la cuenta.`;
}

export function formatConceptConfirmationReply(params: {
  concept: string;
  totalCount: number;
  byCategory: Array<{ category: string; count: number; examples: string[] }>;
}): string {
  const lines = [
    `Encontré ${params.totalCount} movimiento${params.totalCount === 1 ? "" : "s"} para «${params.concept}»:`,
  ];
  for (const group of params.byCategory) {
    const ex = group.examples.length > 0 ? ` (ej.: ${group.examples.slice(0, 2).join(", ")})` : "";
    lines.push(`- ${group.category}: ${group.count}${ex}`);
  }
  lines.push("¿Querés que calcule el total con estos movimientos? Respondé «sí» para confirmar o «no» para cancelar.");
  return lines.join("\n");
}

/**
 * Guard for open-ended 2nd LLM responses: ensures the model did not invent any monetary
 * figure that wasn't present in the SQL/tool data delivered to it.
 */
export function verifyOpenAnswerNumbers(answerText: string, allowedDataText: string): boolean {
  const allowed = new Set(extractAmountsFromText(allowedDataText).map((a) => a.cents));
  const mentioned = extractAmountsFromText(answerText);
  for (const candidate of mentioned) {
    // Allow small plain counts (1..12) without currency symbols (e.g. "3 consejos", "2 meses")
    if (candidate.currency === null && !answerText.includes(`$${candidate.raw}`) && candidate.cents <= 1200n && candidate.cents % 100n === 0n) {
      continue;
    }
    if (!allowed.has(candidate.cents)) {
      return false;
    }
  }
  return true;
}

const AFFIRMATIVE_MUTATION_PAST =
  /(?:^|[^a-z])(registre|guarde|anote|cargue|corregi|actualice|modifique|elimine|borre|deshice|anule)(?=$|[^a-z])/g;

const AFFIRMATIVE_MUTATION_COMPOUND =
  /(?:^|[^a-z])(quedo|quedaron|fue|fueron|esta|estan|he|ha|han|se)\s+(registrad[oa]s?|guardad[oa]s?|anotad[oa]s?|cargad[oa]s?|corregid[oa]s?|actualizad[oa]s?|modificad[oa]s?|eliminad[oa]s?|borrad[oa]s?|deshech[oa]s?|anulad[oa]s?|registro|guardo|anoto|cargo|corrigio|actualizo|modifico|elimino|borro|deshizo|anulo)(?=$|[^a-z])/g;

const NEGATION_BEFORE_VERB =
  /\b(?:no|nunca|tampoco|todavia\s+no|aun\s+no|sin)\s+(?:se\s+)?(?:(?:lo|la|los|las|te)\s+)?(?:(?:pude|pudimos|puedo|he|ha|han|fue|quedo)\s+)?$/;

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
      const before = folded.slice(Math.max(0, verbStart - 40), verbStart).split(/[.!?;:\n]/).pop() ?? "";
      if (!NEGATION_BEFORE_VERB.test(before)) {
        return true;
      }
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
