import assert from "node:assert/strict";
import { test } from "node:test";
import { fixedPaymentReference, groupMovementFeedByDay, mergeMovementFeed } from "../../src/features/movements/transactions/transactions.ts";

function transaction(id, occurred_at, created_at = occurred_at) {
  return {
    id,
    kind: "expense",
    amount: "1.00",
    currency_code: "ARS",
    account_id: "account-a",
    category_id: "category-a",
    note: null,
    occurred_at,
    created_at,
  };
}

function transfer(id, occurred_at, created_at = occurred_at) {
  return {
    id,
    account_id: "account-a",
    transfer_account_id: "account-b",
    amount: "1.00",
    currency_code: "ARS",
    note: null,
    occurred_at,
    created_at,
  };
}

test("intercala transferencias e ingresos o gastos por instante real", () => {
  const transactions = [
    transaction("t-old", "2026-11-24T14:00:00+02:00"),
    transaction("t-new", "2026-11-24T16:00:00Z"),
  ];
  const transfers = [
    transfer("x-new", "2026-11-24T15:00:00-03:00"),
  ];

  assert.deepEqual(
    mergeMovementFeed(transactions, transfers).map(({ type, data }) => [type, data.id]),
    [
      ["transfer", "x-new"],
      ["transaction", "t-new"],
      ["transaction", "t-old"],
    ],
  );
  assert.deepEqual(transactions.map(({ id }) => id), ["t-old", "t-new"]);
});

test("desempata por creación e identificador y limita el historial a 100", () => {
  const occurred = "2026-11-24T12:00:00Z";
  const older = "2026-11-24T12:01:00Z";
  const newer = "2026-11-24T12:02:00Z";
  const tied = mergeMovementFeed(
    [transaction("a", occurred, newer), transaction("z", occurred, newer)],
    [transfer("x", occurred, older)],
  );
  assert.deepEqual(tied.map(({ data }) => data.id), ["z", "a", "x"]);

  const transactions = Array.from({ length: 100 }, (_, index) =>
    transaction(`t-${index}`, "2026-11-23T12:00:00Z"),
  );
  const recentTransfer = transfer("x-recent", "2026-11-24T12:00:00Z");
  const result = mergeMovementFeed(transactions, [recentTransfer]);
  assert.equal(result.length, 100);
  assert.equal(result[0].type, "transfer");
  assert.equal(result[0].data.id, "x-recent");
});

test("muestra la referencia original de un pago de gasto fijo convertido", () => {
  assert.equal(
    fixedPaymentReference({ original_amount: 10, original_currency: "USD", rate: 1645, dollar_type: "oficial" }, "ARS"),
    "Referencia original: USD 10,00 · Dólar Oficial (ARS 1.645 por USD)",
  );
  assert.equal(
    fixedPaymentReference({ original_amount: "1250.5", original_currency: "USD", rate: "1500.25", dollar_type: "blue" }, "ARS"),
    "Referencia original: USD 1.250,50 · Dólar Blue (ARS 1.500,25 por USD)",
  );
  assert.equal(
    fixedPaymentReference({ original_amount: 10, original_currency: "USD" }, "ARS"),
    "Referencia original: USD 10,00",
  );
});

test("omite la referencia original cuando no hay conversión o faltan datos", () => {
  assert.equal(fixedPaymentReference({ original_amount: 8000, original_currency: "ARS", rate: null, dollar_type: null }, "ARS"), null);
  assert.equal(fixedPaymentReference(null, "ARS"), null);
  assert.equal(fixedPaymentReference(undefined, "ARS"), null);
  assert.equal(fixedPaymentReference({ original_currency: "USD", rate: 1645 }, "ARS"), null);
  assert.equal(fixedPaymentReference({ original_amount: 0, original_currency: "USD", rate: 1645 }, "ARS"), null);
  assert.equal(fixedPaymentReference({ original_amount: "no-numero", original_currency: "USD", rate: 1645 }, "ARS"), null);
});

test("conserva el estado vacío sin inventar movimientos", () => {
  assert.deepEqual(mergeMovementFeed([], []), []);
  assert.deepEqual(groupMovementFeedByDay([]), []);
});

test("agrupa por el día de Buenos Aires aunque los instantes crucen medianoche UTC", () => {
  const movements = mergeMovementFeed(
    [
      transaction("t-23", "2026-11-24T02:30:00Z"),
      transaction("t-24", "2026-11-24T03:15:00Z"),
    ],
    [transfer("x-23", "2026-11-23T23:00:00-03:00")],
  );

  const days = groupMovementFeedByDay(movements);
  assert.deepEqual(days.map(({ key }) => key), ["2026-11-24", "2026-11-23"]);
  assert.deepEqual(days.map(({ items }) => items.map(({ data }) => data.id)), [
    ["t-24"],
    ["t-23", "x-23"],
  ]);
  assert.ok(days.every(({ label }) => label.includes("2026")));
});
