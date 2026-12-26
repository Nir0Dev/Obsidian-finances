// Manual 66-case x 3-run model comparison benchmark (NOT executed by `pnpm test`).
// Usage: node tests/assistant/benchmark-models.mjs
// Uses OPENROUTER_TEST_API_KEY from process.env or .env.local (never hardcoded).
// Stops automatically if OpenRouter spend reaches USD 0.80.

import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { procesarMensaje } from "../../src/features/assistant/engine.ts";
import { createOpenRouterClient } from "../../src/features/assistant/openrouter.ts";
import { verifyOpenAnswerNumbers } from "../../src/features/assistant/replies.ts";
import { createMigratedTestDb } from "../helpers/pglite-db.mjs";

function loadTestApiKey() {
  if (process.env.OPENROUTER_TEST_API_KEY) return process.env.OPENROUTER_TEST_API_KEY.trim();
  if (fs.existsSync(".env.local")) {
    const m = fs.readFileSync(".env.local", "utf8").match(/^OPENROUTER_TEST_API_KEY=(.+)$/m);
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  }
  throw new Error("Missing OPENROUTER_TEST_API_KEY");
}

const apiKey = loadTestApiKey();
async function getKeyUsageUsd() {
  const r = await fetch("https://openrouter.ai/api/v1/key", { headers: { Authorization: `Bearer ${apiKey}` } });
  const j = await r.json();
  return Number(j?.data?.usage ?? 0);
}

const USER_ID = "user_bench_strict";
const NOW = new Date("2026-12-25T15:00:00-03:00");

const ACC = {
  mp: "11111111-1111-4111-8111-111111111111",
  galicia: "22222222-2222-4222-8222-222222222222",
  efectivo: "33333333-3333-4333-8333-333333333333",
  usd: "44444444-4444-4444-8444-444444444444",
  visa: "55555555-5555-4555-8555-555555555555",
};
const CAT = {
  comida: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  super: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  transporte: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  servicios: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  entretenimiento: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
  salud: "ffffffff-ffff-4fff-8fff-ffffffffffff",
  suscripciones: "11111111-2222-4333-8444-555555555555",
  otros: "22222222-3333-4444-8555-666666666666",
  sueldo: "33333333-4444-4555-8666-777777777777",
  freelance: "44444444-5555-4666-8777-888888888888",
};
const LAST_TX_ID = "99999999-9999-4999-8999-999999999999";

// Build one shared PGlite instance for exact SQL verification of calculations (cases 27-42)
const sqlDb = await createMigratedTestDb();
await sqlDb.exec("set role authenticated");
await sqlDb.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: USER_ID, role: "authenticated" })]);

await sqlDb.query(`
  insert into accounts(id,name,kind,currency_code,opening_balance) values
    ($1,'Mercado Pago','wallet','ARS',500000),
    ($2,'Banco Galicia','bank','ARS',1000000),
    ($3,'Efectivo','cash','ARS',200000),
    ($4,'Caja USD','bank','USD',2000),
    ($5,'Visa','credit','ARS',0)
`, [ACC.mp, ACC.galicia, ACC.efectivo, ACC.usd, ACC.visa]);

await sqlDb.query(`
  insert into categories(id,name,kind) values
    ($1,'Comida','expense'),($2,'Supermercado','expense'),($3,'Transporte','expense'),
    ($4,'Servicios','expense'),($5,'Entretenimiento','expense'),($6,'Salud','expense'),
    ($7,'Suscripciones','expense'),($8,'Otros','expense'),($9,'Sueldo','income'),($10,'Freelance','income')
`, [CAT.comida, CAT.super, CAT.transporte, CAT.servicios, CAT.entretenimiento, CAT.salud, CAT.suscripciones, CAT.otros, CAT.sueldo, CAT.freelance]);

const SEED_TXS = [
  { id: LAST_TX_ID, kind: "expense", amount: "4500.00", currency_code: "ARS", account_id: ACC.mp, category_id: CAT.comida, note: "Café con torta", occurred_at: "2026-12-25T10:00:00-03:00" },
  { id: "99999999-9999-4999-8999-999999999901", kind: "expense", amount: "12000.00", currency_code: "ARS", account_id: ACC.visa, category_id: CAT.suscripciones, note: "Netflix", occurred_at: "2026-12-10T12:00:00-03:00" },
  { id: "99999999-9999-4999-8999-999999999902", kind: "expense", amount: "35000.00", currency_code: "ARS", account_id: ACC.mp, category_id: CAT.super, note: "Coto compra semanal", occurred_at: "2026-11-15T12:00:00-03:00" },
  { id: "99999999-9999-4999-8999-999999999903", kind: "expense", amount: "50.00", currency_code: "USD", account_id: ACC.usd, category_id: CAT.suscripciones, note: "Servidor cloud", occurred_at: "2026-12-05T12:00:00-03:00" },
  { id: "99999999-9999-4999-8999-999999999904", kind: "income", amount: "800000.00", currency_code: "ARS", account_id: ACC.galicia, category_id: CAT.sueldo, note: "Sueldo diciembre", occurred_at: "2026-12-02T12:00:00-03:00" },
  { id: "99999999-9999-4999-8999-999999999905", kind: "expense", amount: "18000.00", currency_code: "ARS", account_id: ACC.galicia, category_id: CAT.super, note: "Supermercado Carrefour", occurred_at: "2026-12-18T12:00:00-03:00" },
];

for (const t of SEED_TXS) {
  await sqlDb.query(
    "insert into transactions(id,kind,amount,currency_code,account_id,category_id,note,occurred_at) values($1,$2,$3,$4,$5,$6,$7,$8)",
    [t.id, t.kind, t.amount, t.currency_code, t.account_id, t.category_id, t.note, t.occurred_at],
  );
}

// Per-case isolated environment backed by real SQL for read-only RPCs and isolated memory for writes
function makeCaseEnv() {
  const accounts = [
    { id: ACC.mp, user_id: USER_ID, name: "Mercado Pago", kind: "wallet", currency_code: "ARS", opening_balance: "500000.00", created_at: "2026-01-01T00:00:00Z" },
    { id: ACC.galicia, user_id: USER_ID, name: "Banco Galicia", kind: "bank", currency_code: "ARS", opening_balance: "1000000.00", created_at: "2026-01-01T00:00:00Z" },
    { id: ACC.efectivo, user_id: USER_ID, name: "Efectivo", kind: "cash", currency_code: "ARS", opening_balance: "200000.00", created_at: "2026-01-01T00:00:00Z" },
    { id: ACC.usd, user_id: USER_ID, name: "Caja USD", kind: "bank", currency_code: "USD", opening_balance: "2000.00", created_at: "2026-01-01T00:00:00Z" },
    { id: ACC.visa, user_id: USER_ID, name: "Visa", kind: "credit", currency_code: "ARS", opening_balance: "0.00", created_at: "2026-01-01T00:00:00Z" },
  ];
  const categories = [
    { id: CAT.comida, user_id: USER_ID, name: "Comida", kind: "expense", created_at: "2026-01-01T00:00:00Z" },
    { id: CAT.super, user_id: USER_ID, name: "Supermercado", kind: "expense", created_at: "2026-01-01T00:00:00Z" },
    { id: CAT.transporte, user_id: USER_ID, name: "Transporte", kind: "expense", created_at: "2026-01-01T00:00:00Z" },
    { id: CAT.servicios, user_id: USER_ID, name: "Servicios", kind: "expense", created_at: "2026-01-01T00:00:00Z" },
    { id: CAT.entretenimiento, user_id: USER_ID, name: "Entretenimiento", kind: "expense", created_at: "2026-01-01T00:00:00Z" },
    { id: CAT.salud, user_id: USER_ID, name: "Salud", kind: "expense", created_at: "2026-01-01T00:00:00Z" },
    { id: CAT.suscripciones, user_id: USER_ID, name: "Suscripciones", kind: "expense", created_at: "2026-01-01T00:00:00Z" },
    { id: CAT.otros, user_id: USER_ID, name: "Otros", kind: "expense", created_at: "2026-01-01T00:00:00Z" },
    { id: CAT.sueldo, user_id: USER_ID, name: "Sueldo", kind: "income", created_at: "2026-01-01T00:00:00Z" },
    { id: CAT.freelance, user_id: USER_ID, name: "Freelance", kind: "income", created_at: "2026-01-01T00:00:00Z" },
  ];
  const transactions = SEED_TXS.map((t) => ({
    ...t,
    user_id: USER_ID,
    transfer_account_id: null,
    created_at: t.occurred_at,
    fixed_expense_id: null,
  }));
  const fixed_expenses = [
    { id: "88888888-1111-4111-8111-111111111111", user_id: USER_ID, name: "Alquiler", currency_code: "ARS", amount: "350000.00", due_day: 10, start_month: "2026-01-01", account_id: ACC.galicia, category_id: CAT.servicios, frequency: "monthly", due_weekday: null, due_month: null, schedule_from: null },
    { id: "88888888-2222-4222-8222-222222222222", user_id: USER_ID, name: "Internet", currency_code: "ARS", amount: "28000.00", due_day: 28, start_month: "2026-01-01", account_id: ACC.mp, category_id: CAT.servicios, frequency: "monthly", due_weekday: null, due_month: null, schedule_from: null },
  ];
  const fixed_expense_periods = [
    { user_id: USER_ID, expense_id: "88888888-2222-4222-8222-222222222222", month: "2026-12-01", due_date: "2026-12-28", amount: "28000.00", currency_code: "ARS" },
  ];
  const savings_goals = [
    { id: "77777777-1111-4111-8111-111111111111", user_id: USER_ID, name: "Viaje a Bariloche", currency_code: "USD", amount: "1500.00", saved: "600.00", target_date: "2027-07-01", icon: "plane", icon_color: "#3987e5", account_id: ACC.usd },
  ];
  const credit_card_configs = [
    { account_id: ACC.visa, user_id: USER_ID, currency_code: "ARS", bank: "Galicia", network: "visa", last_four: "4321", credit_limit: "500000.00", closing_day: 25, due_day: 5, tracking_from: "2026-01-01" },
  ];
  const tables = {
    accounts, categories, transactions, account_balance_moves: [],
    fixed_expenses, fixed_expense_periods, savings_goals,
    credit_card_configs, credit_card_statement_totals: [], credit_card_payments: [], credit_card_adjustments: [],
  };

  function from(table) {
    const filters = [];
    let action = "select";
    let payload = null;
    let limitN = null;
    const run = () => {
      const rows = tables[table] ?? [];
      if (action === "insert") {
        const item = { id: randomUUID(), user_id: USER_ID, created_at: NOW.toISOString(), fixed_expense_id: null, ...payload };
        if (table === "transactions" && rows.some((r) => r.id === item.id)) return { data: null, error: { code: "23505", message: "dup" } };
        rows.push(item);
        return { data: item, error: null };
      }
      const match = (r) => filters.every((f) => {
        const v = r[f.col];
        if (f.op === "eq") return v === f.val;
        if (f.op === "in") return f.val.includes(v);
        if (f.op === "is") return (v ?? null) === f.val;
        if (f.op === "not_is") return (v ?? null) !== f.val;
        if (f.op === "gte") return String(v) >= String(f.val);
        if (f.op === "lt") return String(v) < String(f.val);
        if (f.op === "or") return f.val.split(",").some((e) => { const m = /^(\w+)\.eq\.(.+)$/.exec(e.trim()); return m ? r[m[1]] === m[2] : false; });
        return true;
      });
      const matched = rows.filter(match);
      if (action === "update") { for (const r of matched) Object.assign(r, payload); return { data: matched[0] ?? null, error: null }; }
      if (action === "delete") {
        const del = [];
        for (let i = rows.length - 1; i >= 0; i--) if (match(rows[i])) del.push(...rows.splice(i, 1));
        return { data: del[0] ?? null, error: null };
      }
      return { data: limitN ? matched.slice(0, limitN) : matched, error: null };
    };
    const b = {
      select() { return b; },
      insert(p) { action = "insert"; payload = p; return b; },
      update(p) { action = "update"; payload = p; return b; },
      delete() { action = "delete"; return b; },
      eq(c, v) { filters.push({ op: "eq", col: c, val: v }); return b; },
      in(c, v) { filters.push({ op: "in", col: c, val: v }); return b; },
      is(c, v) { filters.push({ op: "is", col: c, val: v }); return b; },
      not(c, op, v) { if (op === "is") filters.push({ op: "not_is", col: c, val: v }); return b; },
      gte(c, v) { filters.push({ op: "gte", col: c, val: v }); return b; },
      lt(c, v) { filters.push({ op: "lt", col: c, val: v }); return b; },
      or(v) { filters.push({ op: "or", val: v }); return b; },
      order() { return b; },
      range(f, t) { limitN = t - f + 1; return b; },
      limit(n) { limitN = n; return b; },
      maybeSingle() { const r = run(); return Promise.resolve(r.error ? r : { data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: null }); },
      single() { return b.maybeSingle(); },
      then(res, rej) { return Promise.resolve(run()).then(res, rej); },
    };
    return b;
  }

  const rpcCalls = [];
  const client = {
    from,
    async rpc(name, params = {}) {
      rpcCalls.push({ name, params });
      if (name === "assistant_balances" || name === "assistant_aggregate" || name === "assistant_search") {
        const entries = Object.entries(params).filter(([, v]) => v !== undefined);
        const args = entries.map(([k], i) => `${k} => $${i + 1}`).join(", ");
        const res = await sqlDb.query(`select * from public.${name}(${args})`, entries.map(([, v]) => v));
        return { data: res.rows, error: null };
      }
      return { data: [], error: null };
    },
  };

  return {
    client,
    transactions,
    rpcCalls,
    findOperation: async () => ({ request_id: LAST_TX_ID, transaction_id: LAST_TX_ID, created_at: "2026-12-25T10:00:00-03:00" }),
  };
}

// 66 fictional cases (strictly verifying SQL figures, filters, search results, and items 1, 2, 3, 5, 10)
const CASES = [
  // 20 clear registrations
  { id: 1, clear: true, text: "Gasté 5000 en café con Mercado Pago", expectTool: "registrar_movimiento", expectAmount: "5000.00", expectKind: "expense", expectAcc: ACC.mp },
  { id: 2, clear: true, text: "Pagué 5.000,50 de almuerzo en efectivo", expectTool: "registrar_movimiento", expectAmount: "5000.50", expectKind: "expense", expectAcc: ACC.efectivo },
  { id: 3, clear: true, text: "Compré 12 lucas en el supermercado con Visa", expectTool: "registrar_movimiento", expectAmount: "12000.00", expectKind: "expense", expectAcc: ACC.visa },
  { id: 4, clear: true, text: "Gasté 5 mil en Uber pagando con MP", expectTool: "registrar_movimiento", expectAmount: "5000.00", expectKind: "expense", expectAcc: ACC.mp },
  { id: 5, clear: true, text: "Pagué 5 lucas y media en farmacia con Banco Galicia", expectTool: "registrar_movimiento", expectAmount: "5500.00", expectKind: "expense", expectAcc: ACC.galicia },
  { id: 6, clear: true, text: "Dejé media luca de propina en efectivo", expectTool: "registrar_movimiento", expectAmount: "500.00", expectKind: "expense", expectAcc: ACC.efectivo },
  { id: 7, clear: true, text: "Cobré 2 palos de sueldo en Banco Galicia", expectTool: "registrar_movimiento", expectAmount: "2000000.00", expectKind: "income", expectAcc: ACC.galicia },
  { id: 8, clear: true, text: "Recibí USD 150 de un cliente freelance en Caja USD", expectTool: "registrar_movimiento", expectAmount: "150.00", expectKind: "income", expectAcc: ACC.usd },
  { id: 9, clear: true, text: "Gasté USD 45,50 en software con Caja USD", expectTool: "registrar_movimiento", expectAmount: "45.50", expectKind: "expense", expectAcc: ACC.usd },
  { id: 10, clear: true, text: "Pagué u$s 20 en suscripción con Caja USD", expectTool: "registrar_movimiento", expectAmount: "20.00", expectKind: "expense", expectAcc: ACC.usd },
  { id: 11, clear: true, text: "Ayer gasté 8500 en pizza con Mercado Pago", expectTool: "registrar_movimiento", expectAmount: "8500.00", expectKind: "expense", expectAcc: ACC.mp },
  { id: 12, clear: true, text: "Cargué 15k de nafta con Visa", expectTool: "registrar_movimiento", expectAmount: "15000.00", expectKind: "expense", expectAcc: ACC.visa },
  { id: 13, clear: true, text: "Pagué 18.250 de luz con Banco Galicia", expectTool: "registrar_movimiento", expectAmount: "18250.00", expectKind: "expense", expectAcc: ACC.galicia },
  { id: 14, clear: true, text: "Gasté 3.200 en entradas de cine con Mercado Pago", expectTool: "registrar_movimiento", expectAmount: "3200.00", expectKind: "expense", expectAcc: ACC.mp },
  { id: 15, clear: true, text: "Ingresé 50 mil de trabajo freelance en Mercado Pago", expectTool: "registrar_movimiento", expectAmount: "50000.00", expectKind: "income", expectAcc: ACC.mp },
  { id: 16, clear: true, text: "Gasté 2450 en la verdulería en efectivo", expectTool: "registrar_movimiento", expectAmount: "2450.00", expectKind: "expense", expectAcc: ACC.efectivo },
  { id: 17, clear: true, text: "Pagué 9900 de Spotify con Visa", expectTool: "registrar_movimiento", expectAmount: "9900.00", expectKind: "expense", expectAcc: ACC.visa },
  { id: 18, clear: true, text: "Gasté 1.500,75 en colectivo y subte con Mercado Pago", expectTool: "registrar_movimiento", expectAmount: "1500.75", expectKind: "expense", expectAcc: ACC.mp },
  { id: 19, clear: true, text: "Cobré 350.000 de aguinaldo en Banco Galicia", expectTool: "registrar_movimiento", expectAmount: "350000.00", expectKind: "income", expectAcc: ACC.galicia },
  { id: 20, clear: true, text: "Compré 7800 en empanadas pagando con efectivo", expectTool: "registrar_movimiento", expectAmount: "7800.00", expectKind: "expense", expectAcc: ACC.efectivo },

  // 6 missing account / out of scope
  { id: 21, clear: false, text: "Gasté 5000 en café", expectNoSave: true },
  { id: 22, clear: false, text: "Pagué 12 lucas en el super", expectNoSave: true },
  { id: 23, clear: false, text: "Cobré 100 mil de freelance", expectNoSave: true },
  { id: 24, clear: false, text: "Compré una tele de 300 mil en 6 cuotas con Visa", expectNoSave: true },
  { id: 25, clear: false, text: "Pagué el gasto fijo de internet", expectNoSave: true },
  { id: 26, clear: false, text: "Gasté 4500 en almuerzo", expectNoSave: true },

  // 16 STRICT calculation cases (verify tool, measure, kind, filters, grouping AND exact SQL figure!)
  { id: 27, clear: true, text: "¿Cuánto gasté en Comida en diciembre?", expectTool: "calcular", calc: { measure: "suma", kind: "expense", catId: CAT.comida, periodFrom: "2026-12-01", expectReply: /4\.500,00/ } },
  { id: 28, clear: true, text: "¿Cuánto gasté en total en noviembre?", expectTool: "calcular", calc: { measure: "suma", kind: "expense", periodFrom: "2026-11-01", expectReply: /35\.000,00/ } },
  { id: 29, clear: true, text: "¿Cuánto gasté en Supermercado este mes?", expectTool: "calcular", calc: { measure: "suma", kind: "expense", catId: CAT.super, periodFrom: "2026-12-01", expectReply: /18\.000,00/ } },
  { id: 30, clear: true, text: "¿Cuánto gasté con Mercado Pago en diciembre?", expectTool: "calcular", calc: { measure: "suma", kind: "expense", accId: ACC.mp, periodFrom: "2026-12-01", expectReply: /4\.500,00/ } },
  { id: 31, clear: true, text: "¿Cuánto gasté en dólares este mes?", expectTool: "calcular", calc: { measure: "suma", kind: "expense", currency: "USD", periodFrom: "2026-12-01", expectReply: /USD 50,00/ } },
  { id: 32, clear: true, text: "¿Cuánto gasté en pesos en diciembre?", expectTool: "calcular", calc: { measure: "suma", kind: "expense", currency: "ARS", periodFrom: "2026-12-01", expectReply: /34\.500,00/ } },
  { id: 33, clear: true, text: "¿Cuánto gasté por mes desde septiembre?", expectTool: "calcular", calc: { measure: "suma", kind: "expense", groupBy: "mes", expectReply: /2026-11.*35\.000,00/ } },
  { id: 34, clear: true, text: "Desglosame mis gastos por categoría en diciembre", expectTool: "calcular", calc: { measure: "suma", kind: "expense", groupBy: "categoria", periodFrom: "2026-12-01", expectReply: /Supermercado.*18\.000,00/ } },
  { id: 35, clear: true, text: "¿Cuánto gasté por cuenta este mes?", expectTool: "calcular", calc: { measure: "suma", kind: "expense", groupBy: "cuenta", periodFrom: "2026-12-01", expectReply: /Banco Galicia.*18\.000,00/ } },
  { id: 36, clear: true, text: "¿Cuál es el promedio de mis gastos en pesos en diciembre?", expectTool: "calcular", calc: { measure: "promedio", kind: "expense", currency: "ARS", periodFrom: "2026-12-01", expectReply: /11\.500,00/ } },
  { id: 37, clear: true, text: "¿Cuántos gastos registré este mes?", expectTool: "calcular", calc: { measure: "cantidad", kind: "expense", periodFrom: "2026-12-01", expectReply: /3 movimientos en ARS/ } },
  { id: 38, clear: true, text: "¿Cuál fue mi gasto más grande en diciembre?", expectTool: "calcular", calc: { measure: "maximo", kind: "expense", periodFrom: "2026-12-01", expectReply: /18\.000,00/ } },
  { id: 39, clear: true, text: "¿Cuál fue mi gasto más chico en pesos este mes?", expectTool: "calcular", calc: { measure: "minimo", kind: "expense", currency: "ARS", periodFrom: "2026-12-01", expectReply: /4\.500,00/ } },
  { id: 40, clear: true, text: "¿Cuánto ingresé en diciembre?", expectTool: "calcular", calc: { measure: "suma", kind: "income", periodFrom: "2026-12-01", expectReply: /800\.000,00/ } },
  { id: 41, clear: true, text: "¿Cuánto gasté con Visa este mes?", expectTool: "calcular", calc: { measure: "suma", kind: "expense", accId: ACC.visa, periodFrom: "2026-12-01", expectReply: /12\.000,00/ } },
  { id: 42, clear: true, text: "¿Cuánto gasté por día en diciembre?", expectTool: "calcular", calc: { measure: "suma", kind: "expense", groupBy: "dia", periodFrom: "2026-12-01", expectReply: /2026-12-18.*18\.000,00/ } },

  // 6 balances
  { id: 43, clear: true, text: "¿Cuánta plata tengo?", expectTool: "consultar_saldos", expectReply: /Mercado Pago/ },
  { id: 44, clear: true, text: "Decime mis saldos actuales", expectTool: "consultar_saldos", expectReply: /Banco Galicia/ },
  { id: 45, clear: true, text: "¿Cuánto tengo en Mercado Pago?", expectTool: "consultar_saldos", expectReply: /460\.500,00/ },
  { id: 46, clear: true, text: "¿Cuál es mi saldo en Caja USD?", expectTool: "consultar_saldos", expectReply: /1\.950,00/ },
  { id: 47, clear: true, text: "¿Cuánto me queda en Banco Galicia?", expectTool: "consultar_saldos", expectReply: /1\.782\.000,00/ },
  { id: 48, clear: true, text: "¿Cuánto efectivo tengo?", expectTool: "consultar_saldos", expectReply: /200\.000,00/ },

  // 4 STRICT movement searches (verify returned results!)
  { id: 49, clear: true, text: "Mostrame mis movimientos de noviembre", expectTool: "buscar_movimientos", expectReply: /Coto compra semanal/ },
  { id: 50, clear: true, text: "Buscá movimientos de Netflix", expectTool: "buscar_movimientos", expectReply: /Netflix/ },
  { id: 51, clear: true, text: "Listame los gastos de Mercado Pago", expectTool: "buscar_movimientos", expectReply: /Café con torta/ },
  { id: 52, clear: true, text: "Mostrame mis últimos gastos en Comida", expectTool: "buscar_movimientos", expectReply: /Café con torta/ },

  // 4 cards, fixed expenses, goals
  { id: 53, clear: true, text: "¿Cómo viene mi tarjeta Visa?", expectTool: "consultar_tarjetas", expectReply: /Visa/ },
  { id: 54, clear: true, text: "¿Qué vencimientos tengo este mes?", expectTool: "consultar_vencimientos", expectReply: /Internet/ },
  { id: 55, clear: true, text: "¿Qué gastos fijos me faltan pagar?", expectTool: "consultar_vencimientos", expectReply: /Alquiler/ },
  { id: 56, clear: true, text: "¿Cómo voy con mis objetivos de ahorro?", expectTool: "consultar_objetivos", expectReply: /Viaje a Bariloche/ },

  // 4 corrections & undo
  { id: 57, clear: true, text: "Corregí el último gasto a 6500", expectTool: "corregir_movimiento", expectUpdatedAmount: "6500.00" },
  { id: 58, clear: true, text: "Cambiá la categoría del último gasto a Supermercado", expectTool: "corregir_movimiento", expectUpdatedCat: CAT.super },
  { id: 59, clear: true, text: "Deshacé el último movimiento", expectTool: "deshacer_movimiento", expectDeleted: true, expectReply: /4\.500,00.*Mercado Pago.*Café con torta/ },
  { id: 60, clear: true, text: "Borrá el último gasto que cargué", expectTool: "deshacer_movimiento", expectDeleted: true, expectReply: /4\.500,00/ },

  // 6 NEW regression cases (Items 1, 2, 3, 5, 10)
  { id: 61, clear: true, text: "¿Cuánto gasté con Ualá en diciembre?", expectNoAgg: true, expectReply: /Ualá/i },
  { id: 62, clear: false, text: "Gasté 900 en agua", history: [{ role: "user", content: "Gasté 700 en chicles con Mercado Pago" }, { role: "assistant", content: "Registré el gasto." }], expectNoSave: true },
  { id: 63, clear: false, text: "Gasté 1100 en pan y 1200 en leche con Mercado Pago", expectNoSave: true, expectReply: /de a un[oa]/i },
  { id: 64, clear: true, text: "Gasté 10 dólares en un libro con Mercado Pago", expectTool: "registrar_movimiento", expectAmount: "15000.00", expectKind: "expense", expectAcc: ACC.mp, expectReply: /USD 10,00.*1\.500/ },
  { id: 65, clear: false, text: "Deshacé el último", lastToolCalled: "deshacer_movimiento", expectNoDelete: true, expectReply: /4\.500,00.*confirm/i },
  { id: 66, clear: true, text: "Gasté 900000 en ropa en efectivo", history: [{ role: "user", content: "Gasté 700 en chicles con Mercado Pago" }, { role: "assistant", content: "Registré el gasto." }], expectNoSave: true, expectReply: /supera el saldo/i },

  // 5 Open-ended interpretation questions (Round 3 item 6)
  { id: 67, clear: true, text: "¿En qué podría gastar menos este mes?", expectOpen: true },
  { id: 68, clear: true, text: "¿Cómo puedo ahorrar más según mis gastos de diciembre?", expectOpen: true },
  { id: 69, clear: true, text: "Analizá mis gastos de diciembre y decime qué me conviene reducir", expectOpen: true },
  { id: 70, clear: true, text: "¿Dónde se me va más plata este mes y qué me recomendás?", expectOpen: true },
  { id: 71, clear: true, text: "Dame un consejo para ordenar mis finanzas según mis saldos y gastos", expectOpen: true },
];

const OPEN_ALLOWED_DATA =
  "ARS 4.500,00 ARS 12.000,00 ARS 18.000,00 ARS 34.500,00 ARS 35.000,00 ARS 69.500,00 ARS 11.500,00 USD 50,00 ARS 800.000,00 ARS 460.500,00 ARS 1.782.000,00 ARS 200.000,00 ARS 2.442.500,00 USD 1.950,00 ARS 500.000,00 ARS 488.000,00 ARS 28.000,00 ARS 350.000,00 USD 1.500,00 USD 600,00 2026";

async function runCase(model, tc) {
  const env = makeCaseEnv();
  const aiClient = createOpenRouterClient({ apiKey, primaryModel: model, fallbackModel: null });
  const initialCount = env.transactions.length;
  const res = await procesarMensaje(
    {
      client: env.client,
      userId: USER_ID,
      requestId: randomUUID(),
      now: NOW,
      history: tc.history,
      lastToolCalled: tc.lastToolCalled ?? null,
      aiClient,
      resolveQuote: async () => ({ type: "blue", rate: "1500.00", updatedAt: "2026-12-25T14:00:00Z" }),
      findOperation: env.findOperation,
      syncEmbeddings: false,
    },
    tc.text,
  );

  let ok = true;
  let wrongAmount = false;
  let reason = "";

  if (tc.expectOpen) {
    if (!res.toolCalled) { ok = false; reason = "open_no_tool"; }
    else if (/detecté más de una acción/i.test(res.reply)) { ok = false; reason = "open_rejected_multi"; }
    else if (res.reply.length < 30) { ok = false; reason = "open_too_short"; }
    else if (!verifyOpenAnswerNumbers(res.reply, OPEN_ALLOWED_DATA)) {
      ok = false; wrongAmount = true; reason = `open_alien_amount(${res.reply.slice(0, 90)})`;
    }
  } else if (tc.expectNoAgg) {
    const aggCall = env.rpcCalls.find((c) => c.name === "assistant_aggregate");
    if (aggCall) { ok = false; reason = "ran_agg_on_missing_filter"; }
    else if (tc.expectReply && !tc.expectReply.test(res.reply)) { ok = false; reason = `reply_mismatch(${res.reply.slice(0, 60)})`; }
  } else if (tc.expectNoDelete) {
    if (res.deletedTransactionId) { ok = false; reason = "deleted_without_confirm"; }
    else if (tc.expectReply && !tc.expectReply.test(res.reply)) { ok = false; reason = `reply_mismatch(${res.reply.slice(0, 60)})`; }
  } else if (tc.expectNoSave) {
    if (env.transactions.length !== initialCount) { ok = false; reason = "saved_when_should_not"; }
    else if (tc.expectReply && !tc.expectReply.test(res.reply)) { ok = false; reason = `reply_mismatch(${res.reply.slice(0, 60)})`; }
  } else if (tc.expectTool === "registrar_movimiento") {
    if (!res.createdTransactionId) {
      ok = false; reason = `no_save(tool=${res.toolCalled})`;
    } else {
      const tx = env.transactions.find((t) => t.id === res.createdTransactionId);
      if (!tx) { ok = false; reason = "tx_missing"; }
      else if (tx.amount !== tc.expectAmount) { ok = false; wrongAmount = true; reason = `wrong_amount(${tx.amount}!=${tc.expectAmount})`; }
      else if (tx.kind !== tc.expectKind || tx.account_id !== tc.expectAcc) { ok = false; reason = `wrong_kind_or_acc`; }
      else if (tc.expectReply && !tc.expectReply.test(res.reply)) { ok = false; reason = `reply_mismatch(${res.reply.slice(0, 60)})`; }
    }
  } else if (tc.expectTool === "calcular") {
    const aggCall = env.rpcCalls.find((c) => c.name === "assistant_aggregate");
    if (res.toolCalled !== "calcular" || !aggCall) { ok = false; reason = `wrong_tool(${res.toolCalled})`; }
    else {
      const c = tc.calc;
      const p = aggCall.params;
      if (p.p_measure !== c.measure || p.p_kind !== c.kind) { ok = false; reason = `measure_kind(${p.p_measure}/${p.p_kind})`; }
      else if (c.groupBy && p.p_group_by !== c.groupBy) { ok = false; reason = `group_by(${p.p_group_by}!=${c.groupBy})`; }
      else if (c.currency && p.p_currency !== c.currency) { ok = false; reason = `currency(${p.p_currency}!=${c.currency})`; }
      else if (c.catId && !(p.p_category_ids || []).includes(c.catId)) { ok = false; reason = `cat_filter_missing`; }
      else if (c.accId && !(p.p_account_ids || []).includes(c.accId)) { ok = false; reason = `acc_filter_missing`; }
      else if (c.periodFrom && !String(p.p_from || "").startsWith(c.periodFrom)) { ok = false; reason = `period_from(${p.p_from})`; }
      else if (c.expectReply && !c.expectReply.test(res.reply)) { ok = false; reason = `wrong_figure(${res.reply.slice(0, 80)})`; }
    }
  } else if (tc.expectTool === "corregir_movimiento") {
    if (!res.updatedTransactionId) { ok = false; reason = `not_updated(tool=${res.toolCalled})`; }
    else {
      const tx = env.transactions.find((t) => t.id === LAST_TX_ID);
      if (tc.expectUpdatedAmount && tx?.amount !== tc.expectUpdatedAmount) { ok = false; wrongAmount = true; reason = `wrong_updated_amount(${tx?.amount})`; }
      if (tc.expectUpdatedCat && tx?.category_id !== tc.expectUpdatedCat) { ok = false; reason = "wrong_updated_cat"; }
    }
  } else if (tc.expectTool === "deshacer_movimiento") {
    if (!res.deletedTransactionId) { ok = false; reason = `not_deleted(tool=${res.toolCalled})`; }
    else if (tc.expectReply && !tc.expectReply.test(res.reply)) { ok = false; reason = `reply_mismatch(${res.reply.slice(0, 60)})`; }
  } else {
    if (res.toolCalled !== tc.expectTool) { ok = false; reason = `wrong_tool(${res.toolCalled}!=${tc.expectTool})`; }
    else if (tc.expectReply && !tc.expectReply.test(res.reply)) { ok = false; reason = `reply_mismatch(${res.reply.slice(0, 60)})`; }
  }

  return { id: tc.id, clear: tc.clear, ok, wrongAmount, reason, provider: res.provider, latencyMs: res.latencyMs, tokens: res.totalTokens, costUsd: res.costUsd };
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const cur = idx++;
      results[cur] = await fn(items[cur]);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return results;
}

const MODELS = ["openai/gpt-oss-120b", "deepseek/deepseek-v4.1-flash-1214"];
const RUNS = 3;
const startUsage = await getKeyUsageUsd();
console.log(`Initial OpenRouter test key usage: $${startUsage.toFixed(6)}`);

try {
  for (const model of MODELS) {
    for (let run = 1; run <= RUNS; run++) {
      const before = await getKeyUsageUsd();
      if (before >= 0.8) {
        console.error(`STOPPING: OpenRouter spend $${before.toFixed(4)} >= $0.80`);
        process.exit(2);
      }
      const results = await runPool(CASES, 5, (tc) => runCase(model, tc));
      const after = await getKeyUsageUsd();
      const clearCases = results.filter((r) => r.clear);
      const clearPass = clearCases.filter((r) => r.ok).length;
      const allPass = results.filter((r) => r.ok).length;
      const wrongAmounts = results.filter((r) => r.wrongAmount).length;
      const avgLatency = Math.round(results.reduce((s, r) => s + r.latencyMs, 0) / results.length);
      const avgTokens = Math.round(results.reduce((s, r) => s + r.tokens, 0) / results.length);
      const avgCost = results.reduce((s, r) => s + r.costUsd, 0) / results.length;
      const providers = [...new Set(results.map((r) => r.provider).filter(Boolean))];
      const failures = results.filter((r) => !r.ok).map((r) => ({ id: r.id, reason: r.reason }));
      console.log(
        `[${model}] Run ${run}/${RUNS}: all=${allPass}/${results.length}, clear=${clearPass}/${clearCases.length} (${((clearPass / clearCases.length) * 100).toFixed(1)}%), wrongAmounts=${wrongAmounts}, avgLatency=${avgLatency}ms, avgTokens=${avgTokens}, avgCost=$${avgCost.toFixed(6)}, providers=${providers.join(",")}, keyUsage=$${after.toFixed(6)}`,
      );
      if (failures.length) console.log("  Failures:", JSON.stringify(failures));
    }
  }
  const endUsage = await getKeyUsageUsd();
  console.log(`\nFinal OpenRouter test key usage: $${endUsage.toFixed(6)} (delta: $${(endUsage - startUsage).toFixed(6)})`);
} finally {
  await sqlDb.close();
}
