import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateBalances, decimalToCents, formatMoney, parsePositiveAmount } from "../../src/lib/money.ts";
import { createOwnCategory, deleteOwnCategory, listOwnCategories, parseCategoryInput, updateOwnCategory, CategoryDataError } from "../../src/features/categories/categories.ts";
import { createOwnTransaction, deleteOwnTransaction, listBalanceMovements, listOwnTransactions, parseTransactionInput, updateOwnTransaction, TransactionDataError } from "../../src/features/movements/transactions/transactions.ts";
import { createClerkSupabaseClient } from "../../src/lib/supabase/client.ts";

const ACCOUNT = "11111111-1111-4111-8111-111111111111";
const CATEGORY = "22222222-2222-4222-8222-222222222222";
const TX = "33333333-3333-4333-8333-333333333333";
const OWNER = "user_synthetic_a";
const input = { kind: "expense", amount: "12.50", account_id: ACCOUNT, category_id: CATEGORY, note: null, occurred_at: "2026-11-10T12:00:00-03:00" };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function withMock(handler, run) {
  const previous = [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, globalThis.fetch];
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_synthetic";
  globalThis.fetch = async (source, init) => {
    const request = new Request(source, init);
    assert.equal(request.headers.get("authorization"), "Bearer synthetic-clerk-token");
    assert.equal(request.headers.get("apikey"), "sb_publishable_synthetic");
    return handler(request);
  };
  try { return await run(createClerkSupabaseClient(async () => "synthetic-clerk-token")); }
  finally {
    if (previous[0] === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = previous[0];
    if (previous[1] === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY; else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = previous[1];
    globalThis.fetch = previous[2];
  }
}

test("importes exactos y saldos independientes por moneda", () => {
  assert.equal(parsePositiveAmount("0,01"), "0.01");
  for (const bad of ["0", "-1", "1.234,56", "0.001", "1000000000000000000", "NaN"]) assert.equal(parsePositiveAmount(bad), null);
  const balances = calculateBalances([
    { id: "ars", currency_code: "ARS", opening_balance: "100.00" },
    { id: "usd", currency_code: "USD", opening_balance: "-5.00" },
  ], [
    { account_id: "ars", currency_code: "ARS", kind: "income", amount: "0.10" },
    { account_id: "ars", currency_code: "ARS", kind: "expense", amount: "0.20" },
    { account_id: "usd", currency_code: "USD", kind: "income", amount: "1.00" },
  ]);
  assert.equal(formatMoney(balances.get("ars"), "ARS"), "ARS 99,90");
  assert.equal(formatMoney(balances.get("usd"), "USD"), "−USD 4,00");
  assert.equal(decimalToCents("123456789012345678.90"), 12345678901234567890n);
  assert.throws(() => calculateBalances([{ id: "ars", currency_code: "ARS", opening_balance: "0.00" }], [{ account_id: "ars", currency_code: "USD", kind: "income", amount: "1.00" }]));
});

test("formularios rechazan categorías y movimientos inválidos", () => {
  const form = new FormData();
  form.set("name", "  Comida  "); form.set("kind", "expense"); form.set("icon", "food"); form.set("icon_color", "#1baf7a");
  assert.deepEqual(parseCategoryInput(form).value, { name: "Comida", kind: "expense", icon: "food", icon_color: "#1baf7a" });
  form.set("kind", "transfer"); assert.ok(parseCategoryInput(form).error);
  form.set("kind", "expense"); form.set("icon", "<script>"); assert.ok(parseCategoryInput(form).error); form.set("icon", "food");
  const tx = new FormData();
  for (const [key, value] of Object.entries({ ...input, amount: "12,50", occurred_at: "2026-11-10", note: "  comida  " })) tx.set(key, value ?? "");
  assert.deepEqual(parseTransactionInput(tx).value, { ...input, note: "comida" });
  for (const [field, bad] of [["amount", "0"], ["kind", "transfer"], ["account_id", "foreign"], ["occurred_at", "2026-02-30"]]) {
    const old = tx.get(field); tx.set(field, bad); assert.ok(parseTransactionInput(tx).error); tx.set(field, old);
  }
});

test("categorías: CRUD privado y conflicto al eliminar categoría usada", async () => {
  const calls = [];
  await withMock(async request => {
    const url = new URL(request.url); calls.push([request.method, url.pathname]);
    if (url.pathname.endsWith("/rpc/update_category_with_movements")) {
      assert.deepEqual(await request.json(), { p_category_id: CATEGORY, p_name: "Supermercado", p_kind: "expense", p_icon: "food", p_icon_color: "#1baf7a", p_confirm_type_change: false });
      return json(0);
    }
    if (request.method === "GET") { assert.equal(url.searchParams.get("user_id"), `eq.${OWNER}`); return json([{ id: CATEGORY, name: "Comida", kind: "expense", icon: "food", icon_color: "#1baf7a" }]); }
    if (request.method === "POST") { assert.deepEqual(await request.json(), { name: "Comida", kind: "expense", icon: "food", icon_color: "#1baf7a" }); return new Response(null, { status: 201 }); }
    assert.equal(url.searchParams.get("id"), `eq.${CATEGORY}`);
    assert.equal(url.searchParams.get("user_id"), `eq.${OWNER}`);
    return json({ code: "23503", message: "referenced" }, 409);
  }, async client => {
    assert.equal((await listOwnCategories(client, OWNER)).length, 1);
    await createOwnCategory(client, { name: "Comida", kind: "expense", icon: "food", icon_color: "#1baf7a" });
    await updateOwnCategory(client, OWNER, CATEGORY, { name: "Supermercado", kind: "expense", icon: "food", icon_color: "#1baf7a" }, false);
    await assert.rejects(deleteOwnCategory(client, OWNER, CATEGORY), error => error instanceof CategoryDataError && error.code === "23503");
  });
  assert.equal(calls.length, 4);
  assert.deepEqual(calls[0], ["GET", "/rest/v1/categories"]);
});

test("una lectura fallida no se confunde con una lista vacía", async () => {
  let categoryReads = 0;
  await withMock(request => {
    const path = new URL(request.url).pathname;
    if (path.endsWith("/categories")) {
      return json({ code: "42501", message: "private detail" }, 403);
    }
    categoryReads += 1;
    return json([]);
  }, client => assert.rejects(
    listOwnCategories(client, OWNER),
    error => error instanceof CategoryDataError && error.code === "42501" && !error.message.includes("private"),
  ));
  assert.equal(categoryReads, 0);
});

test("las categorías existentes siguen disponibles antes de aplicar la migración", async () => {
  await withMock(request => {
    const url = new URL(request.url);
    assert.equal(url.searchParams.get("user_id"), `eq.${OWNER}`);
    return json([{ id: CATEGORY, name: "Comida", kind: "expense" }]);
  }, async client => {
    assert.equal((await listOwnCategories(client, OWNER))[0].name, "Comida");
  });
});

test("movimientos: valida pertenencia, tipo y moneda derivada antes de escribir", async () => {
  const seen = [];
  await withMock(async request => {
    const url = new URL(request.url); seen.push([request.method, url.pathname]);
    if (url.pathname.endsWith("/accounts")) { assert.equal(url.searchParams.get("user_id"), `eq.${OWNER}`); assert.equal(url.searchParams.get("id"), `eq.${ACCOUNT}`); return json({ id: ACCOUNT, kind: "bank", currency_code: "ARS", opening_balance: "12.50" }); }
    if (url.pathname.endsWith("/categories")) { assert.equal(url.searchParams.get("user_id"), `eq.${OWNER}`); assert.equal(url.searchParams.get("kind"), "eq.expense"); return json({ id: CATEGORY }); }
    if (request.method === "GET") return json([]);
    assert.equal(request.method, "POST");
    assert.deepEqual(await request.json(), { ...input, currency_code: "ARS" });
    return new Response(null, { status: 201 });
  }, client => createOwnTransaction(client, OWNER, input));
  assert.equal(seen.filter(([method]) => method === "POST").length, 1);
});

test("movimientos: un gasto no puede superar el saldo, salvo en cuentas de crédito", async () => {
  const OTHER = "44444444-4444-4444-8444-444444444444";
  const movements = [
    { account_id: ACCOUNT, transfer_account_id: null, currency_code: "ARS", kind: "expense", amount: "5.00" },
    { account_id: OTHER, transfer_account_id: ACCOUNT, currency_code: "ARS", kind: "transfer", amount: "2.50" },
  ];
  const attempt = async (value, kind = "bank") => {
    let writes = 0;
    let error = null;
    await withMock(request => {
      const url = new URL(request.url);
      if (url.pathname.endsWith("/accounts")) return json({ id: ACCOUNT, kind, currency_code: "ARS", opening_balance: "10.00" });
      if (url.pathname.endsWith("/categories")) return json({ id: CATEGORY });
      if (request.method === "GET") {
        assert.equal(url.searchParams.get("user_id"), `eq.${OWNER}`);
        return json(movements);
      }
      writes++;
      return new Response(null, { status: 201 });
    }, client => createOwnTransaction(client, OWNER, value).catch(reason => { error = reason; }));
    return { writes, code: error?.code };
  };
  assert.deepEqual(await attempt({ ...input, amount: "7.50" }), { writes: 1, code: undefined });
  assert.deepEqual(await attempt({ ...input, amount: "7.51" }), { writes: 0, code: "insufficient_balance" });
  assert.deepEqual(await attempt({ ...input, kind: "income", amount: "99.00" }), { writes: 1, code: undefined });
  assert.deepEqual(await attempt({ ...input, amount: "99.00" }, "credit"), { writes: 1, code: undefined });
});

test("movimientos: cuenta o categoría ajena impide escritura", async () => {
  for (const missing of ["accounts", "categories"]) {
    let writes = 0;
    await withMock(request => {
      const path = new URL(request.url).pathname;
      if (path.endsWith("/transactions")) writes++;
      return json(path.endsWith(`/${missing}`) ? null : { id: CATEGORY, currency_code: "ARS" });
    }, client => assert.rejects(createOwnTransaction(client, OWNER, input), error => error instanceof TransactionDataError && error.code === (missing === "accounts" ? "account_missing" : "category_missing")));
    assert.equal(writes, 0);
  }
});

test("movimientos: consulta, edición y borrado filtran propietario y excluyen transferencias", async () => {
  await withMock(async request => {
    const url = new URL(request.url);
    if (url.pathname.endsWith("/accounts")) return json({ id: ACCOUNT, kind: "bank", currency_code: "ARS", opening_balance: "0.00" });
    if (url.pathname.endsWith("/categories")) return json({ id: CATEGORY });
    assert.equal(url.searchParams.get("user_id"), `eq.${OWNER}`);
    assert.equal(url.searchParams.get("kind"), url.searchParams.get("select")?.includes("transfer_account_id") ? "in.(income,expense,transfer)" : "in.(income,expense)");
    if (request.method === "PATCH" || request.method === "DELETE") { assert.equal(url.searchParams.get("id"), `eq.${TX}`); return json({ id: TX }); }
    if (url.searchParams.get("select")?.includes("occurred_at")) return json([{ id: TX, ...input, currency_code: "ARS" }]);
    return json([{ account_id: ACCOUNT, currency_code: "ARS", kind: "expense", amount: "12.50" }]);
  }, async client => {
    assert.equal((await listOwnTransactions(client, OWNER)).length, 1);
    assert.equal((await listBalanceMovements(client, OWNER)).length, 1);
    await updateOwnTransaction(client, OWNER, TX, input);
    await deleteOwnTransaction(client, OWNER, TX);
  });
});

test("editar un gasto respeta el saldo sin contar el movimiento original", async () => {
  const OTHER = "44444444-4444-4444-8444-444444444444";
  const attempt = async (amount, { opening = "20.00", previous = { kind: "expense", amount: "15.00", account_id: ACCOUNT }, kind = "bank" } = {}) => {
    let writes = 0;
    let error = null;
    await withMock(request => {
      const url = new URL(request.url);
      if (url.pathname.endsWith("/accounts")) return json({ id: ACCOUNT, kind, currency_code: "ARS", opening_balance: opening });
      if (url.pathname.endsWith("/categories")) return json({ id: CATEGORY });
      if (request.method === "PATCH") { writes++; return json({ id: TX }); }
      assert.equal(url.searchParams.get("user_id"), `eq.${OWNER}`);
      if (url.searchParams.get("id") === `eq.${TX}`) return json(previous);
      return json(previous.account_id === ACCOUNT ? [{ ...previous, transfer_account_id: null, currency_code: "ARS" }] : []);
    }, client => updateOwnTransaction(client, OWNER, TX, { ...input, amount }).catch(reason => { error = reason; }));
    return error ? error.code : writes;
  };
  assert.equal(await attempt("20.00"), 1);
  assert.equal(await attempt("20.01"), "insufficient_balance");
  // Cuenta ya en negativo: mantener o reducir el gasto sigue permitido, aumentarlo no.
  assert.equal(await attempt("15.00", { opening: "5.00" }), 1);
  assert.equal(await attempt("15.01", { opening: "5.00" }), "insufficient_balance");
  // Un ingreso convertido en gasto deja de sumar al saldo.
  assert.equal(await attempt("20.01", { previous: { kind: "income", amount: "15.00", account_id: ACCOUNT } }), "insufficient_balance");
  // Al mover el gasto desde otra cuenta se compara con el saldo de la nueva.
  assert.equal(await attempt("15.00", { opening: "14.99", previous: { kind: "expense", amount: "15.00", account_id: OTHER } }), "insufficient_balance");
  assert.equal(await attempt("99.00", { kind: "credit" }), 1);
});

test("ingreso usa categoría de ingreso y al editar un movimiento ajeno no se modifica nada", async () => {
  const income = { ...input, kind: "income", amount: "0.01" };
  await withMock(async request => {
    const url = new URL(request.url);
    if (url.pathname.endsWith("/accounts")) return json({ id: ACCOUNT, currency_code: "USD" });
    if (url.pathname.endsWith("/categories")) { assert.equal(url.searchParams.get("kind"), "eq.income"); return json({ id: CATEGORY }); }
    assert.equal(url.searchParams.get("user_id"), `eq.${OWNER}`);
    assert.equal(url.searchParams.get("kind"), "in.(income,expense)");
    assert.equal((await request.json()).currency_code, "USD");
    return json(null);
  }, client => assert.rejects(updateOwnTransaction(client, OWNER, TX, income), error => error instanceof TransactionDataError && error.code === "not_found"));
});

test("errores de Supabase se propagan sin exponer detalle de base de datos", async () => {
  await withMock(request => {
    const url = new URL(request.url);
    if (url.pathname.endsWith("/categories")) return json({ code: "42501", message: "private internal detail" }, 403);
    return json({ code: "42501", message: "private internal detail" }, 403);
  }, async client => {
    await assert.rejects(listOwnCategories(client, OWNER), error => error instanceof CategoryDataError && error.code === "42501" && !error.message.includes("private"));
    await assert.rejects(listOwnTransactions(client, OWNER), error => error instanceof TransactionDataError && error.code === "42501" && !error.message.includes("private"));
  });
});
