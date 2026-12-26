import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { procesarMensaje } from "../../src/features/assistant/engine.ts";
import { syncUserEmbeddings } from "../../src/features/assistant/embeddings.ts";
import { createMigratedTestDb } from "../helpers/pglite-db.mjs";

const USER_ID = "user_reg";
const ACC_MP = "11111111-1111-4111-8111-111111111111";
const ACC_EF = "22222222-2222-4222-8222-222222222222";
const ACC_USD = "33333333-3333-4333-8333-333333333333";
const CAT_COMIDA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CAT_ROPA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function makeMemEnv(initial = {}) {
  const accounts = initial.accounts ?? [
    { id: ACC_MP, user_id: USER_ID, name: "Mercado Pago", kind: "wallet", currency_code: "ARS", opening_balance: "150000.00", created_at: "2026-01-01T00:00:00Z" },
    { id: ACC_EF, user_id: USER_ID, name: "Efectivo", kind: "cash", currency_code: "ARS", opening_balance: "40000.00", created_at: "2026-01-01T00:00:00Z" },
    { id: ACC_USD, user_id: USER_ID, name: "Caja USD", kind: "bank", currency_code: "USD", opening_balance: "1000.00", created_at: "2026-01-01T00:00:00Z" },
  ];
  const categories = initial.categories ?? [
    { id: CAT_COMIDA, user_id: USER_ID, name: "Comida", kind: "expense", created_at: "2026-01-01T00:00:00Z" },
    { id: CAT_ROPA, user_id: USER_ID, name: "Ropa", kind: "expense", created_at: "2026-01-01T00:00:00Z" },
    { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", user_id: USER_ID, name: "Otros", kind: "expense", created_at: "2026-01-01T00:00:00Z" },
  ];
  const transactions = [...(initial.transactions ?? [])];
  const tables = {
    accounts,
    categories,
    transactions,
    account_balance_moves: [],
    credit_card_configs: [],
    credit_card_statement_totals: [],
    credit_card_payments: [],
    credit_card_adjustments: [],
  };
  let aggCalls = 0;

  function from(table) {
    const filters = [];
    let action = "select";
    let payload = null;
    let limitN = null;
    const run = () => {
      const rows = tables[table] ?? [];
      if (action === "insert") {
        const item = { id: randomUUID(), user_id: USER_ID, created_at: "2026-12-25T15:00:00-03:00", fixed_expense_id: null, ...payload };
        if (table === "transactions" && rows.some((r) => r.id === item.id)) {
          return { data: null, error: { code: "23505", message: "dup" } };
        }
        rows.push(item);
        return { data: item, error: null };
      }
      const match = (r) =>
        filters.every((f) => {
          const v = r[f.col];
          if (f.op === "eq") return v === f.val;
          if (f.op === "in") return f.val.includes(v);
          if (f.op === "is") return (v ?? null) === f.val;
          if (f.op === "gte") return String(v) >= String(f.val);
          if (f.op === "lt") return String(v) < String(f.val);
          if (f.op === "or") {
            return f.val.split(",").some((e) => {
              const m = /^(\w+)\.eq\.(.+)$/.exec(e.trim());
              return m ? r[m[1]] === m[2] : false;
            });
          }
          return true;
        });
      const matched = rows.filter(match);
      if (action === "update") {
        for (const r of matched) Object.assign(r, payload);
        return { data: matched[0] ?? null, error: null };
      }
      if (action === "delete") {
        const del = [];
        for (let i = rows.length - 1; i >= 0; i--) {
          if (match(rows[i])) del.push(...rows.splice(i, 1));
        }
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
      gte(c, v) { filters.push({ op: "gte", col: c, val: v }); return b; },
      lt(c, v) { filters.push({ op: "lt", col: c, val: v }); return b; },
      or(v) { filters.push({ op: "or", val: v }); return b; },
      order() { return b; },
      range(f, t) { limitN = t - f + 1; return b; },
      limit(n) { limitN = n; return b; },
      maybeSingle() {
        const r = run();
        if (r.error) return Promise.resolve(r);
        return Promise.resolve({ data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: null });
      },
      single() { return b.maybeSingle(); },
      then(res, rej) { return Promise.resolve(run()).then(res, rej); },
    };
    return b;
  }

  return {
    get aggCalls() { return aggCalls; },
    transactions,
    client: {
      from,
      async rpc(name) {
        if (name === "assistant_aggregate") {
          aggCalls++;
          return { data: [{ currency_code: "ARS", group_key: null, group_label: null, movement_count: 1, value: "99999.00" }], error: null };
        }
        if (name === "assistant_balances") {
          return { data: accounts.map((a) => ({ account_id: a.id, name: a.name, kind: a.kind, currency_code: a.currency_code, opening_balance: a.opening_balance, balance: a.opening_balance })), error: null };
        }
        return { data: [], error: null };
      },
    },
  };
}

function mockTools(toolCalls, content = null) {
  return {
    primaryModel: "openai/gpt-oss-120b",
    fallbackModel: null,
    async chat() {
      return {
        model: "openai/gpt-oss-120b",
        provider: "CoreWeave",
        content,
        toolCalls: toolCalls.map((tc, i) => ({
          id: `call_${i}`,
          type: "function",
          function: { name: tc.name, arguments: JSON.stringify(tc.args) },
        })),
        usage: { promptTokens: 50, completionTokens: 20, totalTokens: 70, costUsd: 0.00001 },
        usedFallback: false,
        latencyMs: 10,
      };
    },
    async embed() {
      throw new Error("no embed");
    },
  };
}

const NOW = new Date("2026-12-25T15:00:00-03:00");

test("regresión 1: filtro no reconocido (cuenta, categoría o fecha inválida) impide calcular, buscar o corregir", async () => {
  const env = makeMemEnv();
  const rCalc = await procesarMensaje(
    {
      client: env.client,
      userId: USER_ID,
      requestId: randomUUID(),
      now: NOW,
      aiClient: mockTools([{ name: "calcular", args: { medida: "suma", tipo: "expense", cuentas: ["Ualá"], mes: "2026-12" } }]),
    },
    "¿Cuánto gasté con Ualá en diciembre?",
  );
  assert.equal(env.aggCalls, 0, "no debe ejecutar assistant_aggregate si la cuenta no existe");
  assert.match(rCalc.reply, /Ualá/i);

  // Invalid date in calcular must not silently run unfiltered
  const rBadDate = await procesarMensaje(
    {
      client: env.client,
      userId: USER_ID,
      requestId: randomUUID(),
      now: NOW,
      aiClient: mockTools([{ name: "calcular", args: { medida: "suma", tipo: "expense", desde: "2026-02-30" } }]),
    },
    "¿Cuánto gasté desde el 30 de febrero?",
  );
  assert.equal(env.aggCalls, 0, "fecha inválida no debe ejecutar cálculo");
  assert.match(rBadDate.reply, /fecha/i);

  // Unknown account in corregir_movimiento must NOT silently pretend it succeeded
  const txId = randomUUID();
  env.transactions.push({ id: txId, user_id: USER_ID, kind: "expense", amount: "1000.00", currency_code: "ARS", account_id: ACC_MP, category_id: CAT_COMIDA, note: "Pan", occurred_at: "2026-12-25T12:00:00-03:00", created_at: "2026-12-25T12:00:00-03:00", fixed_expense_id: null });
  const rFix = await procesarMensaje(
    {
      client: env.client,
      userId: USER_ID,
      requestId: randomUUID(),
      now: NOW,
      aiClient: mockTools([{ name: "corregir_movimiento", args: { cuenta: "Ualá" } }]),
      findOperation: async () => ({ request_id: txId, transaction_id: txId, created_at: NOW.toISOString() }),
    },
    "Cambialo a Ualá",
  );
  assert.equal(rFix.updatedTransactionId, undefined);
  assert.match(rFix.reply, /Ualá/i);
});

test("regresión 2 y 13: cuenta e importe salen SOLO del mensaje actual; no hereda cuenta de turnos anteriores", async () => {
  const env = makeMemEnv();
  const history = [
    { role: "user", content: "Gasté 700 en chicles con Mercado Pago" },
    { role: "assistant", content: "Registré el gasto de ARS 700,00 en Mercado Pago." },
  ];

  // Missing account in current message MUST ask even if Mercado Pago appeared in history
  const r1 = await procesarMensaje(
    {
      client: env.client,
      userId: USER_ID,
      requestId: randomUUID(),
      now: NOW,
      history,
      aiClient: mockTools([{ name: "registrar_movimiento", args: { tipo: "expense", importe: "900", cuenta: "Mercado Pago", categoria: "Comida", nota: "Agua" } }]),
    },
    "Gasté 900 en agua",
  );
  assert.equal(env.transactions.length, 0);
  assert.equal(r1.pendingAction?.type, "complete_registration");

  // Regression 13: "Gasté 900000 en ropa en efectivo" after Mercado Pago in history must resolve Efectivo and reject for insufficient balance
  const r2 = await procesarMensaje(
    {
      client: env.client,
      userId: USER_ID,
      requestId: randomUUID(),
      now: NOW,
      history,
      aiClient: mockTools([{ name: "registrar_movimiento", args: { tipo: "expense", importe: "900000", cuenta: "Efectivo", categoria: "Ropa", nota: "Ropa" } }]),
    },
    "Gasté 900000 en ropa en efectivo",
  );
  assert.equal(env.transactions.length, 0);
  // The movement is kept so the next message only has to fix it; its account is still Efectivo.
  assert.equal(r2.pendingAction?.draft.accountId, "22222222-2222-4222-8222-222222222222");
  assert.match(r2.reply, /supera el saldo/);
});

test("regresión 3: múltiples gastos o múltiples tool calls nunca guardan solo uno en silencio", async () => {
  const env = makeMemEnv();
  const rMultiAmount = await procesarMensaje(
    {
      client: env.client,
      userId: USER_ID,
      requestId: randomUUID(),
      now: NOW,
      aiClient: mockTools([{ name: "registrar_movimiento", args: { tipo: "expense", importe: "1100", cuenta: "Mercado Pago", categoria: "Comida", nota: "Pan" } }]),
    },
    "Gasté 1100 en pan y 1200 en leche con Mercado Pago",
  );
  assert.equal(env.transactions.length, 0, "no debe guardar solo uno cuando hay dos importes");
  assert.match(rMultiAmount.reply, /de a uno/i);

  const rMultiTools = await procesarMensaje(
    {
      client: env.client,
      userId: USER_ID,
      requestId: randomUUID(),
      now: NOW,
      aiClient: mockTools([
        { name: "registrar_movimiento", args: { tipo: "expense", importe: "1100", cuenta: "Mercado Pago", categoria: "Comida" } },
        { name: "registrar_movimiento", args: { tipo: "expense", importe: "1200", cuenta: "Mercado Pago", categoria: "Comida" } },
      ]),
    },
    "Gasté 1100 en pan y 1200 en leche con Mercado Pago",
  );
  assert.equal(env.transactions.length, 0);
  assert.match(rMultiTools.reply, /de a un[oa]/i);
});

test("regresión 5: gasto en USD en cuenta ARS usa resolveQuote y muestra original, cotización y débito", async () => {
  const env = makeMemEnv();
  const r = await procesarMensaje(
    {
      client: env.client,
      userId: USER_ID,
      requestId: randomUUID(),
      now: NOW,
      aiClient: mockTools([{ name: "registrar_movimiento", args: { tipo: "expense", importe: "10", moneda: "USD", cuenta: "Mercado Pago", categoria: "Otros", nota: "Libro" } }]),
      resolveQuote: async () => ({ type: "blue", rate: "1500.00", updatedAt: "2026-12-25T14:00:00Z" }),
    },
    "Gasté 10 dólares en un libro con Mercado Pago",
  );
  assert.equal(env.transactions.length, 1);
  assert.equal(env.transactions[0].amount, "15000.00");
  assert.match(r.reply, /US\$ 10\b/);
  assert.match(r.reply, /\$ 15\.000/);
  assert.match(r.reply, /1\.500/);
});

test("regresión 10 y 11: deshacer nombra importe/cuenta/nota, pide confirmación al deshacer dos veces seguidas, e informa error de recordOperation", async () => {
  const env = makeMemEnv();
  const tx1 = randomUUID();
  const tx2 = randomUUID();
  env.transactions.push(
    { id: tx1, user_id: USER_ID, kind: "expense", amount: "2000.00", currency_code: "ARS", account_id: ACC_MP, category_id: CAT_COMIDA, note: "Café", occurred_at: "2026-12-25T11:00:00-03:00", created_at: "2026-12-25T11:00:00-03:00", fixed_expense_id: null },
    { id: tx2, user_id: USER_ID, kind: "expense", amount: "3500.00", currency_code: "ARS", account_id: ACC_MP, category_id: CAT_COMIDA, note: "Medialunas", occurred_at: "2026-12-25T12:00:00-03:00", created_at: "2026-12-25T12:00:00-03:00", fixed_expense_id: null },
  );

  // First undo must name amount, account, note
  const u1 = await procesarMensaje(
    {
      client: env.client,
      userId: USER_ID,
      requestId: randomUUID(),
      now: NOW,
      aiClient: mockTools([{ name: "deshacer_movimiento", args: {} }]),
      findOperation: async () => ({ request_id: tx2, transaction_id: tx2, created_at: NOW.toISOString() }),
    },
    "Deshacé el último",
  );
  assert.equal(u1.deletedTransactionId, tx2);
  assert.match(u1.reply, /\$ 3\.500/);
  assert.match(u1.reply, /Mercado Pago/);
  assert.match(u1.reply, /Medialunas/);

  // Second consecutive undo right after an undo must ask for confirmation showing the next movement
  const u2 = await procesarMensaje(
    {
      client: env.client,
      userId: USER_ID,
      requestId: randomUUID(),
      now: NOW,
      lastToolCalled: "deshacer_movimiento",
      aiClient: mockTools([{ name: "deshacer_movimiento", args: {} }]),
      findOperation: async () => ({ request_id: tx1, transaction_id: tx1, created_at: NOW.toISOString() }),
    },
    "Deshacé el último",
  );
  assert.equal(u2.deletedTransactionId, undefined, "no debe borrar el segundo movimiento sin confirmar");
  assert.equal(u2.pendingAction?.type, "confirm_undo");
  assert.match(u2.reply, /\$ 2\.000/);
  assert.match(u2.reply, /Café/);

  // Regression 11: recordOperation failure must be reported clearly
  const rFailOp = await procesarMensaje(
    {
      client: env.client,
      userId: USER_ID,
      requestId: randomUUID(),
      now: NOW,
      aiClient: mockTools([{ name: "registrar_movimiento", args: { tipo: "expense", importe: "1500", cuenta: "Efectivo", categoria: "Comida", nota: "Agua" } }]),
      recordOperation: async () => { throw new Error("db write failed"); },
    },
    "Gasté 1500 en agua en efectivo",
  );
  assert.match(rFailOp.reply, /no se pudo registrar el historial|no vas a poder deshacerlo/i);
});

test("regresión 12: respuesta sin tool call no puede afirmar mutación ni inventar importes", async () => {
  const env = makeMemEnv();
  const rFakeSave = await procesarMensaje(
    {
      client: env.client,
      userId: USER_ID,
      requestId: randomUUID(),
      now: NOW,
      aiClient: mockTools([], "Listo, registré el gasto de ARS 5.000,00 en Mercado Pago."),
    },
    "Hola, ¿podés registrar mi gasto?",
  );
  assert.doesNotMatch(rFakeSave.reply, /registré el gasto/i);
});

test("regresión 9: syncUserEmbeddings pagina más allá de 1000 filas", async () => {
  const totalTx = 1200;
  const allTx = Array.from({ length: totalTx }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    note: `Nota ${i}`,
    category_id: CAT_COMIDA,
  }));
  const mockClient = {
    from(table) {
      let rangeStart = 0;
      let rangeEnd = 999;
      const b = {
        select() { return b; },
        eq() { return b; },
        in() { return b; },
        order() { return b; },
        limit(n) { rangeEnd = rangeStart + n - 1; return b; },
        range(f, t) { rangeStart = f; rangeEnd = t; return b; },
        upsert() { return Promise.resolve({ error: null }); },
        then(res) {
          if (table === "transactions") return Promise.resolve({ data: allTx.slice(rangeStart, rangeEnd + 1), error: null }).then(res);
          if (table === "categories") return Promise.resolve({ data: [{ id: CAT_COMIDA, name: "Comida" }], error: null }).then(res);
          return Promise.resolve({ data: [], error: null }).then(res);
        },
      };
      return b;
    },
  };
  const ai = {
    async embed(texts) {
      return {
        model: "baai/bge-m3",
        provider: "Parasail",
        vectors: texts.map(() => new Array(1024).fill(0)),
        usage: { promptTokens: texts.length, completionTokens: 0, totalTokens: texts.length, costUsd: 0 },
        latencyMs: 1,
      };
    },
  };
  const res = await syncUserEmbeddings({ client: mockClient, userId: USER_ID, aiClient: ai, batchSize: 200 });
  assert.equal(res.indexedCount, totalTx, "debe paginar e indexar los 1200 movimientos, no cortarse en 1000");
});

test("regresión 8 (SQL): búsqueda léxica por palabras significativas y tolerancia a errores de tipeo", async () => {
  const db = await createMigratedTestDb();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const one = async (sql, params = []) => (await q(sql, params))[0];
  try {
    await db.exec("set role authenticated");
    await q("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: "user_typo", role: "authenticated" })]);
    const acc = (await one("insert into accounts(name,kind,currency_code,opening_balance) values('MP','wallet','ARS',10000) returning id")).id;
    const cat = (await one("insert into categories(name,kind) values('Suscripciones','expense') returning id")).id;
    const txNet = (await one("insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',12000,'Netflix plan estándar','2026-12-10T12:00:00-03:00') returning id", [acc, cat])).id;
    const txFarm = (await one("insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',9800,'Farmacia del pueblo remedios','2026-12-11T12:00:00-03:00') returning id", [acc, cat])).id;
    const goal = (await one("insert into savings_goals(name,currency_code,amount,saved) values('Viaje a Bariloche','USD',1500,600) returning id")).id;

    // Without vector (lexical+typo only): "netflis" -> Netflix, "farmasia" -> Farmacia, "lo del viaje" -> Viaje a Bariloche
    const rNet = await q("select source_id from public.assistant_search('netflis', null, 'transaction', null, null, null, null, 0.5, 10)");
    assert.ok(rNet.some((r) => r.source_id === txNet), "netflis debe encontrar Netflix");

    const rFarm = await q("select source_id from public.assistant_search('farmasia', null, 'transaction', null, null, null, null, 0.5, 10)");
    assert.ok(rFarm.some((r) => r.source_id === txFarm), "farmasia debe encontrar Farmacia");

    const rGoal = await q("select source_id from public.assistant_search('lo del viaje', null, 'goal', null, null, null, null, 0.5, 10)");
    assert.ok(rGoal.some((r) => r.source_id === goal), "'lo del viaje' debe encontrar 'Viaje a Bariloche'");
  } finally {
    await db.close();
  }
});
