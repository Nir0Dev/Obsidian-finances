import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeCurrentAlerts } from "../../src/features/alerts/current-alerts.ts";

test("el contador suma gastos por pagar, movimientos sin cuenta y saldos negativos", () => {
  const result = summarizeCurrentAlerts(
    [{ id: "neg", name: "Cuenta", opening_balance: "-3.00", currency_code: "USD" }],
    [{ kind: "expense", account_id: null, amount: "1.00", currency_code: "ARS" }, { kind: "transfer", account_id: null, amount: "1.00", currency_code: "ARS" }],
    [{ id: "past", pending: [{ due_date: "2026-12-18" }, { due_date: "2026-12-01" }] },
      { id: "today", pending: [{ due_date: "2026-12-19" }] },
      { id: "future", pending: [{ due_date: "2026-12-20" }] }, { id: "paid", pending: [] }],
    "2026-12-19",
  );
  assert.deepEqual(result.due.map(item => item.id), ["past", "today"]);
  assert.equal(result.pending, 1);
  assert.equal(result.negative.length, 1);
  assert.equal(result.count, 4);
});

test("distingue cero alertas de un contador incompleto", () => {
  assert.equal(summarizeCurrentAlerts([], [], [], "2026-12-19").count, 0);
  assert.equal(summarizeCurrentAlerts([], [], null, "2026-12-19").count, null);
});

test("la deuda de una tarjeta no es una alerta de saldo en descubierto", () => {
  const result = summarizeCurrentAlerts([
    { id: "card", kind: "credit", name: "Tarjeta", opening_balance: "-310.00", currency_code: "ARS" },
    { id: "bank", kind: "bank", name: "Cuenta", opening_balance: "-5.00", currency_code: "ARS" },
  ], [], [], "2026-12-19");
  assert.deepEqual(result.negative.map(account => account.id), ["bank"]);
  assert.equal(result.count, 1);
});
