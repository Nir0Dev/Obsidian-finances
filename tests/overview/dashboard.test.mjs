import assert from "node:assert/strict";
import { test } from "node:test";
import {
  consolidateCurrentBalance,
  convertDailyTrend,
  getDailyTrendMovements,
  summarizeDashboard,
  summarizeExpensesByCategory,
} from "../../src/features/overview/dashboard.ts";
import { calculateBalances } from "../../src/lib/money.ts";
import { createClerkSupabaseClient } from "../../src/lib/supabase/client.ts";
import {
  listOwnMonthlyMovements,
  listOwnTransactions,
  TransactionDataError,
} from "../../src/features/movements/transactions/transactions.ts";

test("distribución de ingresos por categoría conserva moneda y excluye egresos", () => {
  const categories = [{ id: "salary", name: "Sueldo", kind: "income" }, { id: "food", name: "Comida", kind: "expense" }];
  const movements = [
    { kind: "income", category_id: "salary", currency_code: "ARS", amount: "10.01" },
    { kind: "income", category_id: "salary", currency_code: "USD", amount: "2.00" },
    { kind: "expense", category_id: "food", currency_code: "ARS", amount: "1.00" },
  ];
  assert.deepEqual(summarizeExpensesByCategory(categories, movements, "income"), [
    { id: "salary", name: "Sueldo", currency: "ARS", amount: 1001n },
    { id: "salary", name: "Sueldo", currency: "USD", amount: 200n },
  ]);
});

test("movimientos recientes aplica mes y propietario antes del límite de 100", async () => {
  const period = { from: "2024-02-01T00:00:00-03:00", to: "2024-03-01T00:00:00-03:00" };
  const previous = [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, globalThis.fetch];
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_synthetic";
  const fixture = [
    ...Array.from({ length: 110 }, (_, i) => ({ id: `newer-${i}`, user_id: "user_synthetic_a", kind: "expense", occurred_at: period.to })),
    { id: "foreign", user_id: "user_synthetic_b", kind: "expense", occurred_at: "2024-02-29T15:00:00Z" },
    { id: "before", user_id: "user_synthetic_a", kind: "income", occurred_at: "2024-02-01T02:59:59Z" },
    { id: "start", user_id: "user_synthetic_a", kind: "income", occurred_at: period.from },
    { id: "leap-day", user_id: "user_synthetic_a", kind: "expense", occurred_at: "2024-03-01T02:59:59Z" },
  ];
  globalThis.fetch = async (source, init) => {
    const request = new Request(source, init);
    assert.equal(request.method, "GET");
    const params = new URL(request.url).searchParams;
    assert.equal(params.get("user_id"), "eq.user_synthetic_a");
    assert.equal(params.get("kind"), "in.(income,expense)");
    assert.deepEqual(params.getAll("occurred_at"), [`gte.${period.from}`, `lt.${period.to}`]);
    assert.equal(params.get("limit"), "100");
    assert.equal(params.get("order"), "occurred_at.desc,created_at.desc,id.desc");
    const filtered = fixture.filter(row => `eq.${row.user_id}` === params.get("user_id")
      && Date.parse(row.occurred_at) >= Date.parse(period.from)
      && Date.parse(row.occurred_at) < Date.parse(period.to)).slice(0, Number(params.get("limit")));
    return new Response(JSON.stringify(filtered), { headers: { "content-type": "application/json" } });
  };
  try {
    const rows = await listOwnTransactions(createClerkSupabaseClient(async () => "synthetic-clerk-token"), "user_synthetic_a", period);
    assert.deepEqual(rows.map(row => row.id), ["start", "leap-day"]);
  } finally {
    if (previous[0] === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = previous[0];
    if (previous[1] === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY; else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = previous[1];
    globalThis.fetch = previous[2];
  }
});

test("separa monedas y no cuenta transferencias como ingresos o gastos", () => {
  const accounts = [
    { id: "ars-a", currency_code: "ARS", opening_balance: "500.00" },
    { id: "ars-b", currency_code: "ARS", opening_balance: "0.00" },
    { id: "usd-a", currency_code: "USD", opening_balance: "10.00" },
  ];

  const balances = calculateBalances(accounts, [
    {
      account_id: "ars-a",
      transfer_account_id: "ars-b",
      currency_code: "ARS",
      kind: "transfer",
      amount: "150.00",
    },
    {
      account_id: "ars-a",
      currency_code: "ARS",
      kind: "income",
      amount: "200.00",
    },
    {
      account_id: "ars-a",
      currency_code: "ARS",
      kind: "expense",
      amount: "25.10",
    },
    {
      account_id: "usd-a",
      currency_code: "USD",
      kind: "income",
      amount: "1.25",
    },
  ]);

  assert.equal(balances.get("ars-a"), 52490n);
  assert.equal(balances.get("ars-b"), 15000n);
  assert.equal(balances.get("usd-a"), 1125n);

  const summary = summarizeDashboard(accounts, balances, [
    { kind: "income", currency_code: "ARS", amount: "200.00" },
    { kind: "expense", currency_code: "ARS", amount: "25.10" },
    { kind: "income", currency_code: "USD", amount: "1.25" },
  ]);

  assert.deepEqual(summary, [
    {
      currency: "ARS",
      balance: 67490n,
      income: 20000n,
      expense: 2510n,
    },
    {
      currency: "USD",
      balance: 1125n,
      income: 125n,
      expense: 0n,
    },
  ]);
});

test("muestra un estado vacío sin inventar importes", () => {
  assert.deepEqual(summarizeDashboard([], new Map(), []), []);
});

test("rechaza saldos ausentes y movimientos con moneda o importe inválidos", () => {
  const accounts = [{ id: "ars-a", currency_code: "ARS" }];
  assert.throws(
    () => summarizeDashboard(accounts, new Map(), []),
    /Falta el saldo/,
  );

  const balances = new Map([["ars-a", 100n]]);
  const orphanSummary = summarizeDashboard(accounts, balances, [
    { kind: "income", currency_code: "USD", amount: "1.00" },
  ]);
  assert.deepEqual(orphanSummary.find(item => item.currency === "USD"), { currency: "USD", income: 100n, expense: 0n, balance: 0n });
  assert.throws(
    () => summarizeDashboard(accounts, balances, [
      { kind: "expense", currency_code: "ARS", amount: "0.00" },
    ]),
    /Importe inválido/,
  );
});

test("agrupa gastos por categoría y moneda, sin contar ingresos", () => {
  const categories = [
    { id: "food", name: "Comida", kind: "expense" },
    { id: "home", name: "Hogar", kind: "expense" },
    { id: "salary", name: "Salario", kind: "income" },
  ];
  const movements = [
    { kind: "expense", category_id: "food", currency_code: "ARS", amount: "12.10" },
    { kind: "expense", category_id: "food", currency_code: "ARS", amount: "3.25" },
    { kind: "expense", category_id: "home", currency_code: "ARS", amount: "20.00" },
    { kind: "expense", category_id: "food", currency_code: "USD", amount: "1.50" },
    { kind: "income", category_id: "salary", currency_code: "ARS", amount: "100.00" },
  ];

  assert.deepEqual(summarizeExpensesByCategory(categories, movements), [
    { id: "home", name: "Hogar", currency: "ARS", amount: 2000n },
    { id: "food", name: "Comida", currency: "ARS", amount: 1535n },
    { id: "food", name: "Comida", currency: "USD", amount: 150n },
  ]);
  assert.deepEqual(summarizeExpensesByCategory(categories, []), []);
});

test("rechaza gastos sin categoría propia o con importe inválido", () => {
  const categories = [{ id: "food", name: "Comida", kind: "expense" }];
  assert.throws(
    () => summarizeExpensesByCategory(categories, [
      { kind: "expense", category_id: "other", currency_code: "ARS", amount: "1.00" },
    ]),
    /categoría inexistente/,
  );
  assert.throws(
    () => summarizeExpensesByCategory(categories, [
      { kind: "expense", category_id: "food", currency_code: "ARS", amount: "0.00" },
    ]),
    /importe inválido/,
  );
});

test("la consulta mensual filtra usuario, fechas y tipo, y pagina todos los resultados", async () => {
  const calls = [];
  const row = {
    kind: "income",
    currency_code: "ARS",
    amount: "1.00",
    category_id: "salary",
  };

  const client = {
    from(value) {
      calls.push(["from", value]);
      return this;
    },
    select(value) {
      calls.push(["select", value]);
      return this;
    },
    eq(field, value) {
      calls.push(["eq", field, value]);
      return this;
    },
    in(field, value) {
      calls.push(["in", field, value]);
      return this;
    },
    gte(field, value) {
      calls.push(["gte", field, value]);
      return this;
    },
    lt(field, value) {
      calls.push(["lt", field, value]);
      return this;
    },
    order(value) {
      calls.push(["order", value]);
      return this;
    },
    range(start, end) {
      calls.push(["range", start, end]);
      return Promise.resolve({
        data: start === 0 ? Array(500).fill(row) : [row],
        error: null,
      });
    },
  };

  const rows = await listOwnMonthlyMovements(
    client,
    "user_synthetic_a",
    "2026-11-01T00:00:00-03:00",
    "2026-12-01T00:00:00-03:00",
  );

  assert.equal(rows.length, 501);
  assert.equal(rows[0].category_id, "salary");
  assert(calls.every((call) => call[0] !== "from" || call[1] === "transactions"));
  assert(calls.some((call) =>
    call[0] === "select" && call[1].split(",").includes("category_id")
  ));
  assert.deepEqual(
    calls.filter(([operation]) => operation === "range"),
    [["range", 0, 499], ["range", 500, 999]],
  );
  assert(calls.some((call) =>
    call[0] === "eq" &&
    call[1] === "user_id" &&
    call[2] === "user_synthetic_a"
  ));
  assert(calls.some((call) =>
    call[0] === "in" &&
    call[1] === "kind" &&
    call[2].join(",") === "income,expense"
  ));
  assert(calls.some((call) =>
    call[0] === "gte" &&
    call[1] === "occurred_at" &&
    call[2] === "2026-11-01T00:00:00-03:00"
  ));
  assert(calls.some((call) =>
    call[0] === "lt" &&
    call[1] === "occurred_at" &&
    call[2] === "2026-12-01T00:00:00-03:00"
  ));
});

test("no oculta un error de permisos como una lista vacía", async () => {
  const client = {
    from() { return this; },
    select() { return this; },
    eq() { return this; },
    in() { return this; },
    gte() { return this; },
    lt() { return this; },
    order() { return this; },
    range() {
      return Promise.resolve({
        data: null,
        error: { code: "42501" },
      });
    },
  };

  await assert.rejects(
    listOwnMonthlyMovements(client, "user_synthetic_a", "inicio", "fin"),
    (error) =>
      error instanceof TransactionDataError &&
      error.code === "42501",
  );
});

test("consolida saldos de ambas monedas e incluye saldos negativos", () => {
  const balances = [{ currency: "ARS", balance: 250000n }, { currency: "USD", balance: -125n }];
  assert.equal(consolidateCurrentBalance(balances, "ARS", "1000"), 125000n);
  assert.equal(consolidateCurrentBalance(balances, "USD", "1000"), 125n);
});

test("no muestra un total parcial cuando falta el tipo de cambio", () => {
  const ars = { currency: "ARS", balance: 250000n };
  const usd = { currency: "USD", balance: 100n };
  assert.equal(consolidateCurrentBalance([ars, usd], "ARS", null), null);
  assert.equal(consolidateCurrentBalance([ars, usd], "USD", "0.00"), null);
  assert.equal(consolidateCurrentBalance([ars, { ...usd, balance: 0n }], "ARS", null), 250000n);
});

test("el gráfico diario combina monedas y excluye traspasos y otros meses", () => {
  const row = (kind, amount, currency_code, occurred_at) => ({ kind, amount, currency_code, occurred_at, account_id: null });
  const moves = getDailyTrendMovements([
    row("income", "2.00", "USD", "2026-12-02T15:00:00Z"),
    row("expense", "1500.00", "ARS", "2026-12-03T15:00:00Z"),
    row("transfer", "20.00", "USD", "2026-12-04T15:00:00Z"),
    row("income", "3000.00", "ARS", "2027-01-01T03:00:00Z"),
  ], { from: "2026-12-01T00:00:00-03:00", to: "2027-01-01T00:00:00-03:00" });
  const ars = convertDailyTrend(moves, "ARS", "1000");
  const usd = convertDailyTrend(moves, "USD", "1000");
  assert.equal(ars.partial, false);
  assert.deepEqual(ars.movements.map(m => [m.currency_code, m.amount]), [["ARS", "2000.00"], ["ARS", "1500.00"]]);
  assert.deepEqual(usd.movements.map(m => [m.currency_code, m.amount]), [["USD", "2.00"], ["USD", "1.50"]]);
  const unavailable = convertDailyTrend(moves, "ARS", null);
  assert.equal(unavailable.partial, true);
  assert.deepEqual(unavailable.movements.map(m => m.amount), ["1500.00"]);
});
