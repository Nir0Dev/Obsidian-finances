import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { procesarMensaje } from "../../src/features/assistant/engine.ts";
import {
  forgetAllAssistantMemories,
  forgetAssistantMemory,
  forgetConceptMemories,
  listAssistantMemories,
  saveCategoryRuleMemory,
  saveConceptChoiceMemories,
  saveDefaultAccountMemory,
  summarizeAssistantMemories,
} from "../../src/features/assistant/memories.ts";
import { mentionsUnmatchedAccount, resolveCategory } from "../../src/features/assistant/resolve.ts";
import { executeAssistantTool } from "../../src/features/assistant/tools.ts";
import { createMigratedTestDb } from "../helpers/pglite-db.mjs";

const USER_A = "user_mem_a";
const USER_B = "user_mem_b";
const NOW = new Date("2026-12-26T12:00:00-03:00");

async function asUser(db, userId) {
  await db.exec("set role authenticated");
  await db.query("select set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ sub: userId, role: "authenticated" }),
  ]);
}

function makeMemEnv(initial = {}) {
  const ACC_MP = "11111111-1111-4111-8111-111111111111";
  const ACC_USD = "22222222-2222-4222-8222-222222222222";
  const CAT_COMIDA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const CAT_SUPER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const CAT_OTROS = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

  const accounts = initial.accounts ?? [
    { id: ACC_MP, user_id: USER_A, name: "Mercado Pago", kind: "wallet", currency_code: "ARS", opening_balance: "150000.00", created_at: "2026-01-01T00:00:00Z" },
    { id: ACC_USD, user_id: USER_A, name: "Billetera Dólar", kind: "wallet", currency_code: "USD", opening_balance: "500.00", created_at: "2026-01-01T00:00:00Z" },
  ];
  const categories = initial.categories ?? [
    { id: CAT_COMIDA, user_id: USER_A, name: "Comida", kind: "expense", created_at: "2026-01-01T00:00:00Z" },
    { id: CAT_SUPER, user_id: USER_A, name: "Supermercado", kind: "expense", created_at: "2026-01-01T00:00:00Z" },
    { id: CAT_OTROS, user_id: USER_A, name: "Otros", kind: "expense", created_at: "2026-01-01T00:00:00Z" },
  ];
  const transactions = [...(initial.transactions ?? [])];
  const assistant_memories = [...(initial.memories ?? [])];
  const tables = {
    accounts,
    categories,
    transactions,
    assistant_memories,
    account_balance_moves: [],
  };
  let searchRows = initial.searchRows ?? [];

  function from(table) {
    const filters = [];
    let action = "select";
    let payload = null;
    let limitN = null;
    let offsetN = 0;
    const run = () => {
      const rows = tables[table] ?? [];
      if (action === "insert") {
        const items = Array.isArray(payload) ? payload : [payload];
        for (const p of items) {
          const item = { id: randomUUID(), user_id: USER_A, created_at: NOW.toISOString(), updated_at: NOW.toISOString(), fixed_expense_id: null, ...p };
          if (table === "transactions" && rows.some((r) => r.id === item.id)) {
            return { data: null, error: { code: "23505", message: "dup" } };
          }
          rows.push(item);
        }
        return { data: rows.at(-1) ?? null, error: null };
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
      return { data: limitN ? matched.slice(offsetN, offsetN + limitN) : matched, error: null };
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
      range(f, t) { offsetN = f; limitN = t - f + 1; return b; },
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
    ACC_MP,
    ACC_USD,
    CAT_COMIDA,
    CAT_SUPER,
    CAT_OTROS,
    transactions,
    memories: assistant_memories,
    setSearchRows(rows) { searchRows = rows; },
    client: {
      from,
      async rpc(name, args) {
        if (name === "assistant_search") {
          return { data: searchRows, error: null };
        }
        if (name === "assistant_aggregate") {
          const ids = new Set(args.p_transaction_ids ?? []);
          const selected = transactions.filter((t) => ids.size === 0 || ids.has(t.id));
          if (selected.length === 0) return { data: [], error: null };
          const total = selected.reduce((sum, t) => sum + Number(t.amount), 0);
          return {
            data: [{ currency_code: selected[0].currency_code, group_key: null, group_label: null, movement_count: selected.length, value: total.toFixed(2) }],
            error: null,
          };
        }
        if (name === "assistant_balances") {
          return { data: accounts.map((a) => ({ account_id: a.id, name: a.name, kind: a.kind, currency_code: a.currency_code, opening_balance: a.opening_balance, balance: a.opening_balance })), error: null };
        }
        return { data: [], error: null };
      },
    },
  };
}

function mockTool(name, args) {
  let calls = 0;
  return {
    get calls() { return calls; },
    primaryModel: "deepseek/deepseek-v4.1-flash-1214",
    fallbackModel: null,
    async chat() {
      calls++;
      return {
        model: "deepseek/deepseek-v4.1-flash-1214",
        provider: "Parasail",
        content: null,
        toolCalls: [{ id: `c_${calls}`, type: "function", function: { name, arguments: JSON.stringify(args) } }],
        usage: { promptTokens: 40, completionTokens: 15, totalTokens: 55, costUsd: 0 },
        usedFallback: false,
        latencyMs: 5,
      };
    },
    async embed() { throw new Error("no embed"); },
  };
}

test("SQL RLS y cascadas: aislamiento entre usuarios, validación de movimiento propio y borrado en cascada / reset", async () => {
  const db = await createMigratedTestDb();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const one = async (sql, params = []) => (await q(sql, params))[0];
  try {
    // Seed User A
    await asUser(db, USER_A);
    const accA = (await one("insert into accounts(name,kind,currency_code,opening_balance) values('Mercado Pago','wallet','ARS',10000) returning id")).id;
    const catA = (await one("insert into categories(name,kind) values('Supermercado','expense') returning id")).id;
    const txA = (await one("insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',5000,'Café con amigos','2026-12-10T12:00:00-03:00') returning id", [accA, catA])).id;

    // Seed User B
    await asUser(db, USER_B);
    const accB = (await one("insert into accounts(name,kind,currency_code,opening_balance) values('Banco Río','bank','ARS',20000) returning id")).id;
    const catB = (await one("insert into categories(name,kind) values('Comida','expense') returning id")).id;
    const txB = (await one("insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',3000,'Cena','2026-12-11T12:00:00-03:00') returning id", [accB, catB])).id;

    // User A inserts all 3 memory types for their own resources
    await asUser(db, USER_A);
    await q("insert into assistant_memories(memory_type,merchant_key,merchant_label,kind,category_id) values('category_rule','coto','Coto','expense',$1)", [catA]);
    await q("insert into assistant_memories(memory_type,account_id,currency_code) values('default_account',$1,'ARS')", [accA]);
    await q("insert into assistant_memories(memory_type,concept_key,concept_label,transaction_id,included) values('concept_choice','salidas con amigos','salidas con amigos',$1,true)", [txA]);
    assert.equal((await q("select id from assistant_memories")).length, 3);

    // User B cannot see User A's memories
    await asUser(db, USER_B);
    assert.equal((await q("select id from assistant_memories")).length, 0, "User B no puede leer recuerdos de User A");

    // User B cannot insert memories pointing to User A's category, account, or transaction!
    await assert.rejects(
      q("insert into assistant_memories(memory_type,merchant_key,merchant_label,kind,category_id) values('category_rule','coto','Coto','expense',$1)", [catA]),
      "User B no puede crear category_rule con categoría de User A",
    );
    await assert.rejects(
      q("insert into assistant_memories(memory_type,account_id,currency_code) values('default_account',$1,'ARS')", [accA]),
      "User B no puede crear default_account con cuenta de User A",
    );
    await assert.rejects(
      q("insert into assistant_memories(memory_type,concept_key,concept_label,transaction_id,included) values('concept_choice','salidas','salidas',$1,true)", [txA]),
      "User B no puede crear concept_choice con movimiento de User A",
    );

    // User B creates their own valid concept_choice, then cannot update it to User A's transaction
    const memB = (await one("insert into assistant_memories(memory_type,concept_key,concept_label,transaction_id,included) values('concept_choice','salidas','salidas',$1,true) returning id", [txB])).id;
    await assert.rejects(
      q("update assistant_memories set transaction_id=$1 where id=$2", [txA, memB]),
      "User B no puede reasignar concept_choice a un movimiento de User A",
    );

    // User B's own memories survive User A's reset!
    await asUser(db, USER_A);
    // Deleting transaction cascades concept_choice
    await q("delete from transactions where id=$1", [txA]);
    assert.equal((await q("select id from assistant_memories where memory_type='concept_choice'")).length, 0, "borrar movimiento borra concept_choice");

    // Deleting category cascades category_rule
    await q("delete from categories where id=$1", [catA]);
    assert.equal((await q("select id from assistant_memories where memory_type='category_rule'")).length, 0, "borrar categoría borra category_rule");

    // Deleting account cascades default_account
    await q("delete from accounts where id=$1", [accA]);
    assert.equal((await q("select id from assistant_memories where memory_type='default_account'")).length, 0, "borrar cuenta borra default_account");

    // Re-create User A data + memories, then run reset_own_finance_data('reset','EMPEZAR DE CERO')
    const accA2 = (await one("insert into accounts(name,kind,currency_code,opening_balance) values('MP','wallet','ARS',5000) returning id")).id;
    const catA2 = (await one("insert into categories(name,kind) values('Super','expense') returning id")).id;
    const txA2 = (await one("insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',1000,'Compra','2026-12-12T12:00:00-03:00') returning id", [accA2, catA2])).id;
    await q("insert into assistant_memories(memory_type,merchant_key,merchant_label,kind,category_id) values('category_rule','dia','Dia','expense',$1)", [catA2]);
    await q("insert into assistant_memories(memory_type,account_id,currency_code) values('default_account',$1,'ARS')", [accA2]);
    await q("insert into assistant_memories(memory_type,concept_key,concept_label,transaction_id,included) values('concept_choice','compras','compras',$1,true)", [txA2]);
    assert.equal((await q("select id from assistant_memories")).length, 3);

    await q("select reset_own_finance_data('reset','EMPEZAR DE CERO')");
    assert.equal((await q("select id from assistant_memories")).length, 0, "Empezar de cero borra todos los recuerdos propios por cascada");

    // User B's memory is still intact!
    await asUser(db, USER_B);
    assert.equal((await q("select id from assistant_memories")).length, 1, "reset de User A no toca recuerdos de User B");
  } finally {
    await db.close();
  }
});

test("categoría por comercio: Coto corregir -> no no guarda, sí guarda y aplica; categoría nombrada gana; comercio inventado no se ofrece", async () => {
  const env = makeMemEnv();
  const txId = randomUUID();
  env.transactions.push({
    id: txId,
    user_id: USER_A,
    kind: "expense",
    amount: "9000.00",
    currency_code: "ARS",
    account_id: env.ACC_MP,
    category_id: env.CAT_COMIDA,
    note: "Coto",
    occurred_at: "2026-12-26T12:00:00-03:00",
    created_at: "2026-12-26T12:00:00-03:00",
    fixed_expense_id: null,
  });

  // 1) Invented merchant by model is NEVER offered
  const rInvented = await procesarMensaje(
    {
      client: env.client,
      userId: USER_A,
      requestId: randomUUID(),
      now: NOW,
      aiClient: mockTool("corregir_movimiento", { categoria: "Supermercado", comercio: "Jumbo" }),
      findOperation: async () => ({ request_id: txId, transaction_id: txId, created_at: NOW.toISOString() }),
    },
    "no, es Supermercado",
  );
  assert.equal(rInvented.pendingAction, null, "comercio inventado no debe ofrecerse");
  assert.doesNotMatch(rInvented.reply, /recuerde/i);

  // Reset category back to Comida and test valid merchant "Coto"
  env.transactions[0].category_id = env.CAT_COMIDA;
  const rOffer = await procesarMensaje(
    {
      client: env.client,
      userId: USER_A,
      requestId: randomUUID(),
      now: NOW,
      history: [{ role: "user", content: "gasté 9000 en Coto con Mercado Pago" }],
      aiClient: mockTool("corregir_movimiento", { categoria: "Supermercado", comercio: "Coto" }),
      findOperation: async () => ({ request_id: txId, transaction_id: txId, created_at: NOW.toISOString() }),
    },
    "no, es Supermercado",
  );
  assert.equal(rOffer.pendingAction?.type, "offer_memory");
  assert.match(rOffer.reply, /¿Querés que recuerde que «Coto» va en Supermercado\?/);

  // 2) Answering "no" does NOT save memory and calls no LLM
  const aiNoCall = mockTool("consultar_saldos", {});
  const rNo = await procesarMensaje(
    { client: env.client, userId: USER_A, requestId: randomUUID(), now: NOW, pendingAction: rOffer.pendingAction, aiClient: aiNoCall },
    "no",
  );
  assert.equal(aiNoCall.calls, 0);
  assert.equal(rNo.reply, "Dale, no lo recuerdo.");
  assert.equal(env.memories.length, 0);

  // 3) Answering "sí" saves memory without calling LLM
  const rYes = await procesarMensaje(
    { client: env.client, userId: USER_A, requestId: randomUUID(), now: NOW, pendingAction: rOffer.pendingAction, aiClient: aiNoCall },
    "sí",
  );
  assert.equal(aiNoCall.calls, 0);
  assert.equal(rYes.didChangeMemories, true);
  assert.equal(env.memories.length, 1);

  // 4) Next registration for Coto uses Supermercado even if model suggests Comida
  const rNext = await procesarMensaje(
    {
      client: env.client,
      userId: USER_A,
      requestId: randomUUID(),
      now: NOW,
      aiClient: mockTool("registrar_movimiento", { tipo: "expense", importe: "3000", cuenta: "Mercado Pago", categoria: "Comida", nota: "Coto" }),
    },
    "gasté 3000 en Coto con Mercado Pago",
  );
  assert.match(rNext.reply, /Supermercado/);
  assert.equal(env.transactions.at(-1).category_id, env.CAT_SUPER);

  // 5) Explicitly naming another category in the user message ALWAYS wins over memory
  const rOverride = await procesarMensaje(
    {
      client: env.client,
      userId: USER_A,
      requestId: randomUUID(),
      now: NOW,
      aiClient: mockTool("registrar_movimiento", { tipo: "expense", importe: "1500", cuenta: "Mercado Pago", categoria: "Comida", nota: "Coto" }),
    },
    "gasté 1500 en Coto en Comida con Mercado Pago",
  );
  assert.match(rOverride.reply, /Comida/);
  assert.equal(env.transactions.at(-1).category_id, env.CAT_COMIDA);

  // 6) Longest merchant name wins
  const resolvedLongest = resolveCategory(
    "expense",
    [
      { id: env.CAT_COMIDA, name: "Comida", kind: "expense" },
      { id: env.CAT_SUPER, name: "Supermercado", kind: "expense" },
    ],
    "Comida",
    "Compra en Coto Digital",
    null,
    [
      { merchant_key: "coto", kind: "expense", category_id: env.CAT_COMIDA },
      { merchant_key: "coto digital", kind: "expense", category_id: env.CAT_SUPER },
    ],
    "gasté 2000 en Coto Digital",
  );
  assert.equal(resolvedLongest.status, "resolved");
  assert.equal(resolvedLongest.category.id, env.CAT_SUPER);
});

test("cuenta habitual: se guarda, se aplica avisando, nunca pisa cuenta inexistente («con Ualá») y no mezcla USD con ARS", async () => {
  const env = makeMemEnv();

  // Save default ARS account
  const rSave = await procesarMensaje(
    {
      client: env.client,
      userId: USER_A,
      requestId: randomUUID(),
      now: NOW,
      aiClient: mockTool("recordar_cuenta_habitual", { cuenta: "Mercado Pago" }),
    },
    "usá siempre Mercado Pago",
  );
  assert.equal(rSave.didChangeMemories, true);
  assert.match(rSave.reply, /voy a usar Mercado Pago para los movimientos en pesos/i);

  // Expense without account -> uses Mercado Pago and says "tu cuenta habitual"
  const rDefault = await procesarMensaje(
    {
      client: env.client,
      userId: USER_A,
      requestId: randomUUID(),
      now: NOW,
      aiClient: mockTool("registrar_movimiento", { tipo: "expense", importe: "3000", categoria: "Supermercado", nota: "Coto" }),
    },
    "gasté 3000 en Coto",
  );
  assert.equal(rDefault.didMutate, true);
  assert.match(rDefault.reply, /Mercado Pago, tu cuenta habitual/);

  // Expense with non-existent account ("con Ualá") -> asks instead of using default!
  const rUnknown = await procesarMensaje(
    {
      client: env.client,
      userId: USER_A,
      requestId: randomUUID(),
      now: NOW,
      aiClient: mockTool("registrar_movimiento", { tipo: "expense", importe: "2500", cuenta: "Ualá", categoria: "Comida", nota: "Café" }),
    },
    "gasté 2500 en café con Ualá",
  );
  assert.equal(rUnknown.didMutate, false);
  assert.equal(rUnknown.pendingAction?.type, "complete_registration");
  assert.match(rUnknown.reply, /¿Con qué cuenta lo registro\?/);

  // Even if model omits `cuenta`, mentioning "con Ualá" still blocks default_account!
  const rUnknownNoArg = await procesarMensaje(
    {
      client: env.client,
      userId: USER_A,
      requestId: randomUUID(),
      now: NOW,
      aiClient: mockTool("registrar_movimiento", { tipo: "expense", importe: "2600", categoria: "Comida", nota: "Café" }),
    },
    "gasté 2600 en café con Ualá",
  );
  assert.equal(rUnknownNoArg.didMutate, false);
  assert.equal(rUnknownNoArg.pendingAction?.type, "complete_registration");

  // USD expense without account -> does NOT use ARS default account!
  const rUsd = await procesarMensaje(
    {
      client: env.client,
      userId: USER_A,
      requestId: randomUUID(),
      now: NOW,
      aiClient: mockTool("registrar_movimiento", { tipo: "expense", importe: "20", moneda: "USD", categoria: "Comida", nota: "Cena" }),
    },
    "gasté 20 dólares en cena",
  );
  assert.equal(rUsd.didMutate, false);
  assert.equal(rUsd.pendingAction?.type, "complete_registration");
});

test("concepto: guarda incluidos y descartados, respeta recuerdos en la segunda consulta, sigue pidiendo confirmación y no re-ofrece si no hay cambios", async () => {
  const tx1 = randomUUID();
  const tx2 = randomUUID();
  const tx3 = randomUUID();
  const env = makeMemEnv({
    transactions: [
      { id: tx1, user_id: USER_A, kind: "expense", amount: "1000.00", currency_code: "ARS", account_id: "11111111-1111-4111-8111-111111111111", category_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", note: "Café con amigos", occurred_at: "2026-12-05T12:00:00-03:00", created_at: "2026-12-05T12:00:00-03:00", fixed_expense_id: null },
      { id: tx2, user_id: USER_A, kind: "expense", amount: "2000.00", currency_code: "ARS", account_id: "11111111-1111-4111-8111-111111111111", category_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", note: "Cena con amigos", occurred_at: "2026-12-06T12:00:00-03:00", created_at: "2026-12-06T12:00:00-03:00", fixed_expense_id: null },
      { id: tx3, user_id: USER_A, kind: "expense", amount: "500.00", currency_code: "ARS", account_id: "11111111-1111-4111-8111-111111111111", category_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", note: "Verdulería", occurred_at: "2026-12-07T12:00:00-03:00", created_at: "2026-12-07T12:00:00-03:00", fixed_expense_id: null },
    ],
    searchRows: [
      { source_type: "transaction", source_id: tx1, content_text: "Café con amigos", similarity: 0.72, lexical_match: true, score: 0.8 },
      { source_type: "transaction", source_id: tx2, content_text: "Cena con amigos", similarity: 0.70, lexical_match: true, score: 0.78 },
      { source_type: "transaction", source_id: tx3, content_text: "Verdulería", similarity: 0.52, lexical_match: false, score: 0.52 },
    ],
  });

  // 1st query: tx1 + tx2 clear, tx3 doubtful
  const q1 = await procesarMensaje(
    {
      client: env.client,
      userId: USER_A,
      requestId: randomUUID(),
      now: NOW,
      aiClient: mockTool("calcular", { medida: "suma", tipo: "expense", concepto: "salidas con amigos", mes: "2026-12" }),
    },
    "¿Cuánto gasté en salidas con amigos este mes?",
  );
  assert.equal(q1.pendingAction?.type, "confirm_concept_aggregate");
  assert.deepEqual(q1.pendingAction.transactionIds, [tx1, tx2]);
  assert.deepEqual(q1.pendingAction.doubtfulIds, [tx3]);

  // Confirm with "sí" -> calculates $ 3.000 and offers offer_memory (tx1,tx2 included; tx3 excluded)
  const c1 = await procesarMensaje(
    { client: env.client, userId: USER_A, requestId: randomUUID(), now: NOW, pendingAction: q1.pendingAction },
    "sí",
  );
  assert.match(c1.reply, /\$ 3\.000/);
  assert.equal(c1.pendingAction?.type, "offer_memory");
  assert.match(c1.reply, /¿Querés que recuerde esta selección para «salidas con amigos» y deje afuera el movimiento dudoso\?/);

  // Accept offer_memory
  const s1 = await procesarMensaje(
    { client: env.client, userId: USER_A, requestId: randomUUID(), now: NOW, pendingAction: c1.pendingAction },
    "sí",
  );
  assert.equal(s1.didChangeMemories, true);
  assert.equal(env.memories.length, 3);

  // 2nd query: even if search misses tx2, remembered tx2 is pulled into clear, and tx3 is left out as excluded!
  env.setSearchRows([
    { source_type: "transaction", source_id: tx1, content_text: "Café con amigos", similarity: 0.72, lexical_match: true, score: 0.8 },
    { source_type: "transaction", source_id: tx3, content_text: "Verdulería", similarity: 0.52, lexical_match: false, score: 0.52 },
  ]);
  const q2 = await procesarMensaje(
    {
      client: env.client,
      userId: USER_A,
      requestId: randomUUID(),
      now: NOW,
      aiClient: mockTool("calcular", { medida: "suma", tipo: "expense", concepto: "salidas con amigos", mes: "2026-12" }),
    },
    "¿Cuánto gasté en salidas con amigos este mes?",
  );
  assert.equal(q2.pendingAction?.type, "confirm_concept_aggregate", "siempre sigue pidiendo confirmación");
  assert.deepEqual(new Set(q2.pendingAction.transactionIds), new Set([tx1, tx2]));
  assert.deepEqual(q2.pendingAction.doubtfulIds, []);
  assert.match(q2.reply, /dejé afuera 1 movimiento que ya habías descartado/i);

  // Confirming again with nothing new does NOT re-offer offer_memory
  const c2 = await procesarMensaje(
    { client: env.client, userId: USER_A, requestId: randomUUID(), now: NOW, pendingAction: q2.pendingAction },
    "sí",
  );
  assert.match(c2.reply, /\$ 3\.000/);
  assert.equal(c2.pendingAction, null, "no vuelve a ofrecer recordar si no hay nada nuevo");
});

test("memories.ts helpers: listar, guardar, resumir, olvidar uno, olvidar concepto y olvidar todo", async () => {
  const env = makeMemEnv();
  const tx1 = randomUUID();
  await saveCategoryRuleMemory(env.client, USER_A, { merchantLabel: "Coto", kind: "expense", categoryId: env.CAT_SUPER });
  await saveDefaultAccountMemory(env.client, USER_A, { accountId: env.ACC_MP, currencyCode: "ARS" });
  await saveConceptChoiceMemories(env.client, USER_A, { conceptLabel: "salidas con amigos", choices: [{ transactionId: tx1, included: true }] });

  const list = await listAssistantMemories(env.client, USER_A);
  assert.equal(list.length, 3);
  const summary = summarizeAssistantMemories(
    list,
    [{ id: env.ACC_MP, name: "Mercado Pago" }],
    [{ id: env.CAT_SUPER, name: "Supermercado" }],
  );
  assert.equal(summary.categoryRules.length, 1);
  assert.equal(summary.defaultAccounts.length, 1);
  assert.equal(summary.concepts.length, 1);
  assert.equal(summary.concepts[0].includedCount, 1);

  await forgetAssistantMemory(env.client, USER_A, summary.categoryRules[0].id);
  assert.equal((await listAssistantMemories(env.client, USER_A)).length, 2);

  await forgetConceptMemories(env.client, USER_A, "salidas con amigos");
  assert.equal((await listAssistantMemories(env.client, USER_A)).length, 1);

  await forgetAllAssistantMemories(env.client, USER_A);
  assert.equal((await listAssistantMemories(env.client, USER_A)).length, 0);
});

test("recuerdos: no se pierden los más viejos, nombrar una categoría de pasada no pisa al modelo y negar no guarda", async () => {
  const env = makeMemEnv();
  for (let i = 0; i < 620; i++) {
    env.memories.push({ id: randomUUID(), user_id: USER_A, memory_type: "concept_choice", concept_key: "c" + i, concept_label: "c" + i, transaction_id: randomUUID(), included: true, updated_at: "2026-12-20T00:00:00Z" });
  }
  env.memories.push({ id: randomUUID(), user_id: USER_A, memory_type: "default_account", account_id: env.ACC_MP, currency_code: "ARS", updated_at: "2026-01-01T00:00:00Z" });
  const all = await listAssistantMemories(env.client, USER_A);
  assert.equal(all.length, 621);
  assert.equal(all.some((m) => m.memory_type === "default_account"), true);

  const cats = [{ id: "m", name: "Mascotas", kind: "expense" }, { id: "c", name: "Comida", kind: "expense" }, { id: "s", name: "Supermercado", kind: "expense" }];
  const rules = [{ merchant_key: "coto", kind: "expense", category_id: "s" }];
  const pick = (text, model) => resolveCategory("expense", cats, model, text, null, rules, text).category.name;
  assert.equal(pick("gasté 500 en comida para el perro", "Mascotas"), "Mascotas");
  assert.equal(pick("gasté 500 en Coto", "Comida"), "Supermercado");
  assert.equal(pick("gasté 500 en Coto en comida", "Supermercado"), "Comida");

  assert.equal(mentionsUnmatchedAccount("gasté 500 en café con Macro"), true);
  assert.equal(mentionsUnmatchedAccount("gasté 500 en café con la visa"), true);
  assert.equal(mentionsUnmatchedAccount("gasté 500 en café con amigos"), false);

  const before = env.memories.length;
  const res = await executeAssistantTool(
    { client: env.client, userId: USER_A, requestId: randomUUID(), now: NOW, userTexts: ["ya no uses siempre Billetera Dólar"] },
    "recordar_cuenta_habitual",
    { cuenta: "Billetera Dólar" },
  );
  assert.match(res.reply, /No cambié nada/);
  assert.equal(env.memories.length, before);
});
