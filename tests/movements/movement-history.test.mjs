import assert from "node:assert/strict";
import { test } from "node:test";
import { buildMovementHistory, filterMovementHistory, listCardMovementLabels, listMovementHistory, movementHistoryHref, readMovementFilters } from "../../src/features/movements/transactions/movement-history.ts";

const wallet = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
const bank = "bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb";
const dining = "cccccccc-1111-4111-8111-cccccccccccc";
const accounts = [{ id: wallet, name: "Billetera" }, { id: bank, name: "Banco dólar" }];
const categories = [{ id: dining, name: "Café", kind: "expense" }, { id: "legacy", name: "Traspaso entre cuentas", kind: "expense" }];
const row = (id, extra = {}) => ({
  id, account_id: wallet, transfer_account_id: null, category_id: dining, kind: "expense", amount: "45.10",
  currency_code: "ARS", note: "Café con leche", occurred_at: "2026-12-01T03:00:00Z", created_at: "2026-12-01T03:00:00Z",
  ...extra,
});
const rows = [
  row("old", { occurred_at: "2026-12-01T02:59:59Z" }),
  row("coffee"),
  row("out", { note: "Traspaso hacia Banco dólar" }),
  row("in", { account_id: bank, kind: "income", amount: "1.00", currency_code: "USD", category_id: "income", note: "Traspaso desde Billetera" }),
  row("legacy", { category_id: "legacy", note: "Traspaso hacia otra cuenta" }),
  row("unassigned", { kind: "income", account_id: null, category_id: "income", note: null }),
];
const receipts = [{ request_id: "transfer-id", expense_id: "out", income_id: "in" }];
const history = buildMovementHistory(rows, receipts, categories);
const ids = params => filterMovementHistory(history, readMovementFilters(params), accounts, categories).map(i => i.data.id).sort();

test("combina filtros, busca sin tilde y corta el mes en UTC-03:00", () => {
  assert.deepEqual(ids({mes:"2026-12",tipo:"expense",q:"cafe 45,10",categoria:dining,metodo:wallet}),["coffee"]);
  assert.deepEqual(ids({mes:"2026-11",q:"café"}),["old"]);
  assert.deepEqual(ids({metodo:"sin-asignar",tipo:"income"}),["unassigned"]);
});

test("agrupa traspasos por recibo, filtra por ambas cuentas y evita contarlos como ingresos o egresos", () => {
  assert.deepEqual(ids({tipo:"transfer",metodo:bank,q:"banco dolar"}),["transfer-id"]);
  assert.deepEqual(ids({tipo:"transfer",metodo:wallet}),["legacy","transfer-id"]);
  assert.deepEqual(ids({tipo:"transfer",categoria:dining}),["transfer-id"]);
  assert.deepEqual(ids({tipo:"income"}),["unassigned"]);
  assert.deepEqual(ids({tipo:"expense"}),["coffee","old"]);
});

test("URLs preservan los filtros y aplican validación de parámetros", () => {
  const filters = readMovementFilters({q:"  comida + café  ",mes:"2026-12",tipo:"transfer",metodo:wallet});
  const url = new URL(movementHistoryHref(filters, 2), "https://example.invalid");
  assert.equal(url.searchParams.get("q"),"comida + café");
  assert.equal(url.searchParams.get("pagina"),"2");
  assert.equal(url.searchParams.get("metodo"),wallet);
  assert.equal(readMovementFilters({mes:"2026-13",tipo:"otro",metodo:["sin-asignar"]}).month,"");
  assert.equal(readMovementFilters({categoria:"not-a-uuid"}).category,"");
});

test("consulta más allá del primer lote y restringe ambas tablas al usuario", async () => {
  const calls = [];
  const db = { from: table => ({
    select() { return this; },
    eq(column, user) { assert.equal(column,"user_id"); assert.equal(user,"test-user"); return this; },
    in() { return this; },
    order() { return this; },
    async range(from, to) {
      calls.push([table,from,to]);
      if (table === "account_balance_moves") return { data: receipts };
      return { data: from === 0 ? Array.from({ length: 500 }, (_, i) => row(String(i))) : [row("found-beyond-500", {note:"busqueda antigua"})] };
    },
  }) };
  const [all, links] = await listMovementHistory(db,"test-user");
  assert.equal(all.length,501);
  assert.deepEqual(links,receipts);
  assert.ok(calls.some(call=>call[0]==="transactions" && call[1]===500));
  assert.equal(filterMovementHistory(buildMovementHistory(all,links,categories),readMovementFilters({q:"antigua"}),accounts,categories)[0].data.id,"found-beyond-500");
});


test("identifica un pago de tarjeta como un solo traspaso y conserva su búsqueda", () => {
  const labels = new Map([["out", "Pago de tarjeta"], ["in", "Pago de tarjeta"], ["coffee", "Cargo de tarjeta"]]);
  const items = buildMovementHistory(rows, receipts, categories, labels);
  const matching = filterMovementHistory(items, readMovementFilters({tipo:"transfer",q:"pago tarjeta"}), accounts, categories);
  assert.equal(matching.length, 1);
  assert.equal(matching[0].data.id, "transfer-id");
  assert.equal(matching[0].rows.length, 2);
  assert.equal(matching[0].cardLabel, "Pago de tarjeta");
  assert.equal(items.find(item => item.data.id === "coffee").cardLabel, "Cargo de tarjeta");
});

test("carga etiquetas de tarjeta aisladas por usuario y tolera un esquema anterior", async () => {
  const makeDb = (absent = false) => ({ from: table => ({
    select() { return this; },
    eq(column, id) { assert.equal(column, "user_id"); assert.equal(id, "owner"); return this; },
    order() { return this; },
    async range() {
      if (absent) return { error: { code: "PGRST205" } };
      return {data: table === "credit_card_payments"
        ? [{expense_id:"out", income_id:"in", reverse_expense_id:"rev-out", reverse_income_id:"rev-in"}]
        : [{transaction_id:"charge"}]};
    },
  }) });
  assert.deepEqual([...await listCardMovementLabels(makeDb(), "owner")], [
    ["out", "Pago de tarjeta"], ["in", "Pago de tarjeta"], ["rev-out", "Anulación de pago"],
    ["rev-in", "Anulación de pago"], ["charge", "Cargo de tarjeta"],
  ]);
  assert.equal((await listCardMovementLabels(makeDb(true), "owner")).size, 0);
});
