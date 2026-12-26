import assert from "node:assert/strict";
import test from "node:test";
import * as replies from "../../src/features/assistant/replies.ts";

const now = new Date("2026-12-18T14:00:00-03:00");
const month = { now, from: "2026-12-01T00:00:00-03:00", to: "2027-01-01T00:00:00-03:00" };
const rows = [
  { currency_code: "ARS", group_key: null, group_label: null, value: "7831.35", movement_count: 2 },
  { currency_code: "USD", group_key: null, group_label: null, value: "18", movement_count: 1 },
];

test("argentino conversacional, centavos opcionales y precisión entera", () => {
  assert.equal(replies.formatChatMoney(123400n, "ARS"), "$ 1.234");
  assert.equal(replies.formatChatMoney(-6521n, "USD"), "−US$ 65,21");
  assert.equal(replies.formatChatMoney(98765432109876543210n, "ARS"), "$ 987.654.321.098.765.432,10");
});

test("agregados naturales conservan monedas, filtros y períodos", () => {
  const options = { measure: "suma", kind: "expense", groupBy: "ninguno", ...month };
  const aggregate = replies.formatAggregateReply(rows, { ...options, appliedFilters: { categories: ["Paseos"], accounts: ["Río"], note: "tren" } });
  assert.match(aggregate, /\$ 7\.831,35 en 2 movimientos y US\$ 18 en 1 movimiento/);
  assert.match(aggregate, /^En lo que va de diciembre (?:gastaste|llevás gastados) en Paseos con Río con «tren» en la nota \$/);
  const previous = replies.formatAggregateReply([], { ...options, from: "2025-11-01", to: "2025-12-01" });
  assert.match(previous, /^En noviembre de 2025 no tenés gastos registrados\.$/);
  const earlier = replies.formatAggregateReply([], { ...options, from: "2026-11-01", to: "2026-12-01" });
  assert.equal(earlier, "En noviembre no tenés gastos registrados.");
  const variants = ["a", "b"].map((requestId) => replies.formatAggregateReply(rows, { ...options, requestId }));
  assert.equal(new Set(variants).size, 2);
  assert.equal(replies.formatAggregateReply(rows, { ...options, requestId: "a" }), variants[0]);
  for (const [measure, expected] of [["promedio", /promedio/i], ["maximo", /más alto/], ["minimo", /más bajo/], ["cantidad", /registraste 2 gastos en pesos/]]) {
    assert.match(replies.formatAggregateReply(rows, { ...options, measure }), expected);
  }
  assert.match(replies.formatAggregateReply(rows.slice(0, 1), { ...options, groupBy: "categoria", appliedFilters: ["categoría: Paseos"], confirmedCount: 2 }), /^El total de gastos en Paseos en lo que va de diciembre, por categoría:\n- Sin asignar:.*\nEl cálculo incluye 2 movimientos/);
});

test("chat conserva contexto en saldos, listas, registro, corrección y deshacer", () => {
  const txn = { kind: "expense", amount: "838.20", currency: "ARS", accountName: "Nube", categoryName: "Paseos", dateISO: "2026-12-18", note: "café", now };
  const responses = [
    replies.formatBalancesReply([{ name: "Nube", kind: "wallet", currency_code: "ARS", balance: "838.20" }]),
    replies.formatCardsReply([{ name: "Visa Río", currency_code: "ARS", debtCents: 83700n, limitCents: null, nextDueDate: "2027-01-18" }], now),
    replies.formatFixedExpensesReply([{ name: "Taller", amount: "837", currency_code: "ARS", due: "2026-12-19", overdueCount: 0, paidThisMonth: false }], now),
    replies.formatGoalsReply([{ name: "Bicicleta", amount: "67", saved: "20", currency_code: "USD", target_date: null }], null, now),
    replies.formatSearchMovementsReply([{ kind: "expense", amount: "837", currency_code: "ARS", occurred_at: "2026-12-17T13:00:00Z" }], { now, fallbackLexical: true }),
    replies.formatTransactionCreatedReply({ ...txn, conversion: { originalAmount: "7", originalCurrency: "USD", rate: "119.7429", dollarType: "Blue" } }),
    replies.formatTransactionUpdatedReply(txn),
    replies.formatTransactionDeletedReply({ ...txn }),
    replies.formatConceptConfirmationReply({ concept: "Arte", clear: [{ amount: "837", currency_code: "ARS", category: "Paseos", note: "Galería", occurred_at: "2026-12-17T13:00:00Z" }], doubtful: [], now }),
  ];
  const patterns = [/Nube.*\$ 838,20/, /debés \$ 837.*18 de enero de 2027/, /vence el 19 de diciembre/, /US\$ 20 de US\$ 67/, /ayer.*\nNo pude buscar por significado/, /fecha de hoy.*US\$ 7.*119,7429/, /Corregí.*838,20/, /Deshice.*Nube/, /1 movimiento que podría.*\n- ayer: \$ 837 en Paseos \(«Galería»\)/];
  responses.forEach((reply, index) => {
    assert.match(reply, patterns[index]);
    assert.doesNotMatch(reply, /[\[\]]|\bmov\./);
  });
  assert.match(replies.formatSearchMovementsReply([], { fallbackLexical: true }), /solo por palabras/);
});

test("los importes de una síntesis deben existir en la misma moneda y con el mismo signo", () => {
  const evidence = "US$ 50 en 2 movimientos y $ 6.714,30 en 1 movimiento. Saldo −$ 83.";
  for (const text of ["Te quedan $5.", "Te quedan $ 5.", "Gastaste $ 50.", "Gastaste US$ 6.714,30.", "Tu saldo es $ 83.", "Gastaste US$ 0.", "Gastaste cinco dólares.", "Gastaste 7."]) {
    assert.equal(replies.verifyOpenAnswerNumbers(text, evidence), false, text);
  }
  for (const text of ["Gastaste US$ 50.", "Pagaste USD 50 en 2 movimientos.", "Gastaste $ 6.714,30.", "Tu saldo es −$ 83."]) {
    assert.equal(replies.verifyOpenAnswerNumbers(text, evidence), true, text);
  }
});


test("el formato no confunde cantidades ni unidades con importes autorizados", () => {
  const evidence = "US$ 5 en 5 movimientos, $ 863 en 2 movimientos";
  assert.equal(replies.verifyOpenAnswerNumbers("Gastaste 5.", evidence), false);
  assert.equal(replies.verifyOpenAnswerNumbers("Gastaste US$ 5 mil.", evidence), false);
  assert.equal(replies.verifyOpenAnswerNumbers("Gastaste US$ 5 000.", evidence), false);
  assert.equal(replies.verifyOpenAnswerNumbers("Gastaste US$ 5e3.", evidence), false);
  assert.equal(replies.verifyOpenAnswerNumbers("Gastaste USD 5 con 5 movimientos.", evidence), true);
  assert.equal(replies.formatModelMoney("Gastaste USD 5,00 y ARS 863,00."), "Gastaste US$ 5 y $ 863.");
});

test("saludos y capacidades con listas numeradas, ventana de 24 horas o subjuntivo pasan sin relajar importes ni mutaciones falsas", () => {
  const greeting = "¡Hola! Puedo ayudarte con:\n1. Consultar tus saldos y tarjetas.\n2. Registrar gastos o corregir los de las últimas 24 horas.\nDecime qué querés que registre.";
  assert.equal(replies.verifyNoToolReply(greeting, "hola, qué podés hacer?"), true);
  assert.equal(replies.verifyNoToolReply("Por ejemplo, podés escribirme: gasté $ 500 en café.", "hola, qué podés hacer?"), false);
  assert.equal(replies.verifyNoToolReply("Podés registrar hasta $ 24 por hora.", "hola, qué podés hacer?"), false);
  assert.equal(replies.verifyNoToolReply("Gastaste 24.", "hola, qué podés hacer?"), false);
  assert.equal(replies.verifyNoToolReply("Listo, registre el gasto.", "hola, qué podés hacer?"), false);
  assert.equal(replies.verifyNoToolReply("Para que sepas, registré el gasto.", "hola, qué podés hacer?"), false);
  assert.equal(replies.verifyNoToolReply("Puedo registrar gastos, y corregir o deshacer los que anoté en las últimas 24 horas.", "hola"), true);
  for (const claim of ["Esto es lo que anoté.", "Ya anoté el gasto.", "Podés deshacer el gasto. Lo registré recién.", "Podés corregir el gasto, ya lo anoté."]) {
    assert.equal(replies.verifyNoToolReply(claim, "hola"), false, claim);
  }
});
