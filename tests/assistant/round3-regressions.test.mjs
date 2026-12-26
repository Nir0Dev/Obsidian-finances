import { executeAssistantTool } from "../../src/features/assistant/tools.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { procesarMensaje } from "../../src/features/assistant/engine.ts";
import { verifyNoToolReply } from "../../src/features/assistant/replies.ts";
import { createMigratedTestDb } from "../helpers/pglite-db.mjs";

const USER_ID = "user_r3";
const ACC_MP = "11111111-1111-4111-8111-111111111111";
const CAT_COMIDA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const NOW = new Date("2026-12-25T15:00:00-03:00");

test("ronda3 punto 1: verifyNoToolReply bloquea confirmaciones falsas con tildes y participios, y permite negaciones y preguntas", () => {
  // All amounts here ARE present in userText so ONLY the mutation-claim guard is tested!
  for (const [reply, userText] of [
    ["Registré el gasto.", "Gasté en café"],
    ["Listo, ya guardé el gasto de 900.", "Gasté 900 en agua"],
    ["Tu gasto quedó registrado.", "Gasté 900 en agua"],
    ["He eliminado el movimiento.", "Borrá el último"],
    ["Eliminé el movimiento.", "Borrá el último"],
    ["Corregí el importe.", "Corregí el último"],
  ]) {
    assert.equal(verifyNoToolReply(reply, userText), false, `debió bloquear: ${reply}`);
  }

  for (const [reply, userText] of [
    ["¿Con qué cuenta lo registro?", "Gasté 900 en agua"],
    ["Todavía no lo registré porque falta la cuenta.", "Gasté 900 en agua"],
    ["No los registré porque mencionaste dos gastos.", "Gasté 900 y 1000"],
  ]) {
    assert.equal(verifyNoToolReply(reply, userText), true, `no debió bloquear: ${reply}`);
  }
});

test("ronda3 punto 2 y 5 (SQL): limpieza 24h borra assistant_requests vencidos por ambos caminos y claim retoma processing viejo", async () => {
  const db = await createMigratedTestDb();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const one = async (sql, params = []) => (await q(sql, params))[0];
  try {
    await db.exec("set role service_role");

    // Punto 2: expired assistant_requests (>24h) must be deleted by BOTH cleanup functions
    const rOld1 = randomUUID();
    const rOld2 = randomUUID();
    const rFresh = randomUUID();
    await q("insert into assistant_requests(user_id,request_id,status,created_at,updated_at) values('u1',$1,'completed', now() - interval '25 hours', now() - interval '25 hours')", [rOld1]);
    await q("insert into assistant_requests(user_id,request_id,status,created_at,updated_at) values('u2',$1,'completed', now() - interval '25 hours', now() - interval '25 hours')", [rOld2]);
    await q("insert into assistant_requests(user_id,request_id,status,created_at,updated_at) values('u1',$1,'completed', now() - interval '1 hour', now() - interval '1 hour')", [rFresh]);

    await q("select public.assistant_cleanup_user_expired_messages('u1')");
    assert.equal((await q("select request_id from assistant_requests where request_id=$1", [rOld1])).length, 0, "limpieza por usuario debe borrar assistant_requests vencidos");
    assert.equal((await q("select request_id from assistant_requests where request_id=$1", [rFresh])).length, 1, "limpieza por usuario no debe borrar assistant_requests recientes");

    await q("select public.assistant_cleanup_expired_messages()");
    assert.equal((await q("select request_id from assistant_requests where request_id=$1", [rOld2])).length, 0, "limpieza global debe borrar assistant_requests vencidos");

    // Punto 5: stale 'processing' request (>2 min) can be reclaimed without staying stuck forever
    const rStuck = randomUUID();
    const c1 = await one("select * from public.assistant_claim_request('u1',$1)", [rStuck]);
    assert.equal(c1.claimed, true);
    const c2 = await one("select * from public.assistant_claim_request('u1',$1)", [rStuck]);
    assert.equal(c2.claimed, false, "processing reciente no se reclama");
    await q("update assistant_requests set updated_at = now() - interval '5 minutes' where request_id=$1", [rStuck]);
    const c3 = await one("select * from public.assistant_claim_request('u1',$1)", [rStuck]);
    assert.equal(c3.claimed, true, "processing viejo (>2 min) debe poder retomarse");
  } finally {
    await db.close();
  }
});

function makeMemEnv(initialTxs = []) {
  const accounts = [
    { id: ACC_MP, user_id: USER_ID, name: "Mercado Pago", kind: "wallet", currency_code: "ARS", opening_balance: "150000.00", created_at: "2026-01-01T00:00:00Z" },
  ];
  const categories = [
    { id: CAT_COMIDA, user_id: USER_ID, name: "Comida", kind: "expense", created_at: "2026-01-01T00:00:00Z" },
  ];
  const transactions = [...initialTxs];
  const tables = { accounts, categories, transactions, account_balance_moves: [] };

  function from(table) {
    const filters = [];
    let action = "select";
    let payload = null;
    let limitN = null;
    const run = () => {
      const rows = tables[table] ?? [];
      const match = (r) => filters.every((f) => {
        const v = r[f.col];
        if (f.op === "eq") return v === f.val;
        if (f.op === "in") return f.val.includes(v);
        if (f.op === "is") return (v ?? null) === f.val;
        if (f.op === "or") return f.val.split(",").some((e) => { const m = /^(\w+)\.eq\.(.+)$/.exec(e.trim()); return m ? r[m[1]] === m[2] : false; });
        return true;
      });
      const matched = rows.filter(match);
      if (action === "update") { for (const r of matched) Object.assign(r, payload); return { data: matched[0] ?? null, error: null }; }
      return { data: limitN ? matched.slice(0, limitN) : matched, error: null };
    };
    const b = {
      select() { return b; },
      update(p) { action = "update"; payload = p; return b; },
      eq(c, v) { filters.push({ op: "eq", col: c, val: v }); return b; },
      in(c, v) { filters.push({ op: "in", col: c, val: v }); return b; },
      is(c, v) { filters.push({ op: "is", col: c, val: v }); return b; },
      or(v) { filters.push({ op: "or", val: v }); return b; },
      order() { return b; },
      range(f, t) { limitN = t - f + 1; return b; },
      limit(n) { limitN = n; return b; },
      maybeSingle() { const r = run(); return Promise.resolve({ data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: null }); },
      then(res, rej) { return Promise.resolve(run()).then(res, rej); },
    };
    return b;
  }

  return {
    transactions,
    client: {
      from,
      async rpc(name) {
        if (name === "assistant_balances") {
          return { data: [{ account_id: ACC_MP, name: "Mercado Pago", kind: "wallet", currency_code: "ARS", opening_balance: "150000.00", balance: "130000.00" }], error: null };
        }
        if (name === "assistant_aggregate") {
          return { data: [{ currency_code: "ARS", group_key: CAT_COMIDA, group_label: "Comida", movement_count: 3, value: "20000.00" }], error: null };
        }
        return { data: [], error: null };
      },
    },
  };
}

test("ronda3 punto 3: corregir_movimiento en otra moneda convierte con resolveQuote y sin cotización no modifica nada", async () => {
  const txId = randomUUID();
  const baseTx = { id: txId, user_id: USER_ID, kind: "expense", amount: "5000.00", currency_code: "ARS", account_id: ACC_MP, category_id: CAT_COMIDA, note: "Libro", occurred_at: "2026-12-25T12:00:00-03:00", created_at: "2026-12-25T12:00:00-03:00", fixed_expense_id: null };

  const ai = {
    primaryModel: "deepseek/deepseek-v4.1-flash-1214",
    fallbackModel: null,
    async chat() {
      return {
        model: "deepseek/deepseek-v4.1-flash-1214",
        provider: "Parasail",
        content: null,
        toolCalls: [{ id: "c1", type: "function", function: { name: "corregir_movimiento", arguments: JSON.stringify({ importe: "12" }) } }],
        usage: { promptTokens: 50, completionTokens: 20, totalTokens: 70, costUsd: 0 },
        usedFallback: false,
        latencyMs: 10,
      };
    },
    async embed() { throw new Error("no embed"); },
  };

  // Without quote -> MUST NOT modify transaction!
  const envNoQuote = makeMemEnv([{ ...baseTx }]);
  const rNoQuote = await procesarMensaje(
    {
      client: envNoQuote.client,
      userId: USER_ID,
      requestId: randomUUID(),
      now: NOW,
      aiClient: ai,
      resolveQuote: async () => null,
      findOperation: async () => ({ request_id: txId, transaction_id: txId, created_at: NOW.toISOString() }),
    },
    "Corregilo a 12 dólares",
  );
  assert.equal(envNoQuote.transactions[0].amount, "5000.00", "sin cotización no debe modificar el importe");
  assert.equal(rNoQuote.updatedTransactionId, undefined);
  assert.match(rNoQuote.reply, /cotización/i);

  // With quote (1500) -> converts USD 12 -> ARS 18000.00 and displays original, quote, and debited ARS
  const envWithQuote = makeMemEnv([{ ...baseTx }]);
  const rQuote = await procesarMensaje(
    {
      client: envWithQuote.client,
      userId: USER_ID,
      requestId: randomUUID(),
      now: NOW,
      aiClient: ai,
      resolveQuote: async () => ({ type: "blue", rate: "1500.00", updatedAt: "2026-12-25T14:00:00Z" }),
      findOperation: async () => ({ request_id: txId, transaction_id: txId, created_at: NOW.toISOString() }),
    },
    "Corregilo a 12 dólares",
  );
  assert.equal(envWithQuote.transactions[0].amount, "18000.00");
  assert.equal(rQuote.updatedTransactionId, txId);
  assert.match(rQuote.reply, /US\$ 12\b/);
  assert.match(rQuote.reply, /\$ 18\.000/);
  assert.match(rQuote.reply, /1\.500/);
});

test("ronda3 punto 6: pregunta abierta con múltiples llamadas de solo lectura ejecuta hasta 3 y responde con consejos verificados", async () => {
  const env = makeMemEnv();
  let callNum = 0;
  const ai = {
    primaryModel: "deepseek/deepseek-v4.1-flash-1214",
    fallbackModel: null,
    async chat(params) {
      callNum++;
      if (callNum === 1) {
        return {
          model: "deepseek/deepseek-v4.1-flash-1214",
          provider: "Parasail",
          content: null,
          toolCalls: [
            { id: "c1", type: "function", function: { name: "calcular", arguments: JSON.stringify({ medida: "suma", tipo: "expense", agrupar_por: "categoria" }) } },
            { id: "c2", type: "function", function: { name: "consultar_saldos", arguments: JSON.stringify({}) } },
          ],
          usage: { promptTokens: 50, completionTokens: 20, totalTokens: 70, costUsd: 0 },
          usedFallback: false,
          latencyMs: 10,
        };
      }
      // 2nd call must have tools undefined and receive both tool results
      assert.equal(params.tools, undefined);
      return {
        model: "deepseek/deepseek-v4.1-flash-1214",
        provider: "Parasail",
        content: "Tu mayor gasto es Comida con ARS 20.000,00 y tenés ARS 130.000,00 en Mercado Pago. Podrías reducir gastos en Comida.",
        toolCalls: [],
        usage: { promptTokens: 80, completionTokens: 30, totalTokens: 110, costUsd: 0 },
        usedFallback: false,
        latencyMs: 10,
      };
    },
    async embed() { throw new Error("no embed"); },
  };

  const res = await procesarMensaje(
    { client: env.client, userId: USER_ID, requestId: randomUUID(), now: NOW, aiClient: ai },
    "¿En qué podría gastar menos?",
  );
  assert.equal(callNum, 2, "debe ejecutar ambas consultas y hacer la segunda llamada de interpretación");
  assert.match(res.reply, /\$ 20\.000/);
  assert.match(res.reply, /reducir/i);

  // If ANY call in a multi-tool batch is a mutation, still reject without executing!
  let mutCallNum = 0;
  const aiMut = {
    ...ai,
    async chat() {
      mutCallNum++;
      return {
        model: "deepseek/deepseek-v4.1-flash-1214",
        provider: "Parasail",
        content: null,
        toolCalls: [
          { id: "m1", type: "function", function: { name: "consultar_saldos", arguments: "{}" } },
          { id: "m2", type: "function", function: { name: "registrar_movimiento", arguments: JSON.stringify({ tipo: "expense", importe: "500", cuenta: "Mercado Pago" }) } },
        ],
        usage: { promptTokens: 50, completionTokens: 20, totalTokens: 70, costUsd: 0 },
        usedFallback: false,
        latencyMs: 10,
      };
    },
  };
  const resMut = await procesarMensaje(
    { client: env.client, userId: USER_ID, requestId: randomUUID(), now: NOW, aiClient: aiMut },
    "Decime mi saldo y anotá 500 en Mercado Pago",
  );
  assert.equal(mutCallNum, 1);
  assert.match(resMut.reply, /de a un[oa]/i);
});


test("consulta tarjeta mencionada incluso cuando el modelo omite el nombre", async () => {
  const env = makeMemEnv();
  const originalRpc = env.client.rpc;
  const originalFrom = env.client.from;
  const cards = [
    { account_id: "river", bank: "Río", currency_code: "ARS", credit_limit: "82000" },
    { account_id: "mountain", bank: "Sierra", currency_code: "ARS", credit_limit: "41400" },
  ];
  env.client.rpc = async (name) => name === "assistant_balances"
    ? { data: [{ account_id: "river", name: "Visa Río", balance: "-671" }, { account_id: "mountain", name: "Master Sierra", balance: "-343" }], error: null }
    : originalRpc(name);
  env.client.from = (table) => {
    if (table !== "credit_card_configs") return originalFrom(table);
    const chain = { select: () => chain, eq: () => chain, order: () => chain, range: async () => ({ data: cards, error: null }) };
    return chain;
  };
  const getCards = (userText, args) => executeAssistantTool(
    { client: env.client, userId: USER_ID, requestId: randomUUID(), now: NOW, userTexts: [userText] },
    "consultar_tarjetas", args,
  );
  for (const args of [{}, { cuenta: "tarjeta de Río" }]) {
    const reply = (await getCards("¿Cuánto debo de la tarjeta de Río?", args)).reply;
    assert.match(reply, /Visa Río.*\$ 671/);
    assert.doesNotMatch(reply, /Sierra/);
  }
  const all = (await getCards("¿Cuánto debo en mis tarjetas?", {})).reply;
  assert.match(all, /Visa Río/);
  assert.match(all, /Master Sierra/);
});

function aggregateChat(currencies, { synthesis = null, empty = null } = {}) {
  const env = makeMemEnv();
  env.client.rpc = async (name, args) => {
    assert.equal(name, "assistant_aggregate");
    const currency = args.p_currency;
    return {
      data: currency === empty ? [] : [{ currency_code: currency, movement_count: currency === "ARS" ? 2 : 1, value: currency === "ARS" ? "6743.19" : "32.57" }],
      error: null,
    };
  };
  const calls = [];
  const answer = { model: "deepseek/deepseek-v4.1-flash-1214", provider: "test", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, latencyMs: 1, finishReason: "stop" };
  const aiClient = { async chat(params) {
    calls.push(params);
    return calls.length === 1 ? { ...answer, content: null, toolCalls: currencies.map((moneda, i) => ({
      id: String(i), type: "function", function: { name: "calcular", arguments: JSON.stringify({ tipo: "expense", medida: "suma", mes: "2026-12", moneda }) },
    })) } : { ...answer, content: synthesis, toolCalls: [] };
  } };
  return { calls, result: procesarMensaje({ client: env.client, userId: USER_ID, requestId: randomUUID(), now: NOW, aiClient }, "¿Cuánto gasté este mes?") };
}

test("cálculos en dos monedas se unen y una síntesis inválida deja la frase del código", async () => {
  const { calls, result } = aggregateChat(["USD", "ARS"], { synthesis: "Gastaste US$ 82.917." });
  const reply = (await result).reply;
  assert.equal(calls.length, 2);
  assert.equal(calls[1].tools, undefined);
  assert.match(reply, /\$ 6\.743,19 en 2 movimientos y US\$ 32,57 en 1 movimiento/);
  assert.doesNotMatch(reply, /82\.917/);
});

test("consulta simple y consulta con un resultado vacío usan una sola llamada y muestran los datos", async () => {
  for (const currencies of [["USD"], ["ARS", "USD"]]) {
    const { calls, result } = aggregateChat(currencies, { empty: "ARS" });
    assert.match((await result).reply, /US\$ 32,57/);
    assert.doesNotMatch((await result).reply, /No encontré/);
    assert.equal(calls.length, 1);
  }
});

test("sugerencia: aceptar solo consulta, rechazar o cambiar de tema no la ejecuta", async () => {
  const env = makeMemEnv();
  const executed = [];
  env.client.rpc = async (name, args) => {
    executed.push({ name, args });
    assert.equal(name, "assistant_aggregate");
    return { data: [{ currency_code: "ARS", group_key: null, group_label: "Comida", movement_count: 2, value: "916.35" }], error: null };
  };
  let calls = 0;
  const response = { toolCalls: [], content: "Dale, decime qué querés consultar.", usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0 } };
  const aiClient = { async chat() {
    calls++;
    return calls === 1 ? { ...response, toolCalls: [{ id: "total", type: "function", function: {
      name: "calcular", arguments: '{"medida":"suma","tipo":"expense","mes":"2026-12"}',
    } }] } : response;
  } };
  const context = { client: env.client, userId: USER_ID, requestId: randomUUID(), now: NOW, aiClient };
  const offer = await procesarMensaje(context, "¿Cuánto gasté este mes?");
  assert.equal(offer.pendingAction.type, "suggested_query");
  assert.match(offer.reply, /separe por categoría/);
  const pending = { ...context, pendingAction: offer.pendingAction };
  const accepted = await procesarMensaje(pending, "sí");
  assert.equal(calls, 1);
  assert.equal(accepted.didMutate, false);
  assert.equal(accepted.pendingAction, null);
  assert.equal(executed[1].args.p_group_by, "categoria");
  assert.equal((await procesarMensaje(pending, "no")).reply, "Dale, cuando quieras.");
  assert.equal((await procesarMensaje(pending, "Buenas, cambiemos de tema")).pendingAction, null);
  assert.equal(calls, 2);
  assert.equal(executed.length, 2);

  const forged = { ...pending, pendingAction: { ...offer.pendingAction, query: { ...offer.pendingAction.query, mode: "registrar_movimiento" } } };
  assert.match((await procesarMensaje(forged, "sí")).reply, /no está disponible/);
  assert.equal(executed.length, 2);
});

test("sugerencia de categoría compara los dos períodos sin otra llamada al modelo", async () => {
  const env = makeMemEnv();
  const starts = [];
  env.client.rpc = async (name, args) => {
    assert.equal(name, "assistant_aggregate");
    assert.deepEqual(args.p_category_ids, [CAT_COMIDA]);
    starts.push(args.p_from);
    return { data: args.p_from.startsWith("2026-12") ? [
      { currency_code: "ARS", group_key: null, group_label: null, movement_count: 1, value: "817.12" },
    ] : [], error: null };
  };
  let calls = 0;
  const aiClient = { async chat() {
    calls++;
    return { toolCalls: [{ id: "cat", type: "function", function: {
      name: "calcular", arguments: '{"medida":"suma","tipo":"expense","mes":"2026-12","categorias":["Comida"]}',
    } }], usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0 } };
  } };
  const ctx = { client: env.client, userId: USER_ID, requestId: randomUUID(), now: NOW, aiClient };
  const offer = await procesarMensaje(ctx, "¿Cuánto gasté en Comida este mes?");
  assert.match(offer.reply, /comparo con el mes pasado/);
  const result = await procesarMensaje({ ...ctx, pendingAction: offer.pendingAction }, "sí");
  assert.equal(calls, 1);
  assert.equal(result.pendingAction, null);
  assert.match(result.reply, /diciembre.*Comida/);
  assert.match(result.reply, /noviembre.*Comida/);
  assert.deepEqual(starts, ["2026-12-01T00:00:00-03:00", "2026-12-01T00:00:00-03:00", "2026-11-01T00:00:00-03:00"]);
});

test("la síntesis no recibe notas ni acepta un importe incrustado en una etiqueta", async () => {
  const note = "NOTA_FICTICIA_QUE_NO_DEBE_SALIR";
  const env = makeMemEnv([{ id: randomUUID(), user_id: USER_ID, kind: "expense", amount: "873.12",
    currency_code: "ARS", account_id: ACC_MP, category_id: CAT_COMIDA, note,
    occurred_at: NOW.toISOString(), created_at: NOW.toISOString() }]);
  const rpc = env.client.rpc;
  env.client.rpc = (name) => name === "assistant_balances"
    ? Promise.resolve({ data: [{ account_id: ACC_MP, name: "Billetera $ 5", currency_code: "ARS", balance: "731.20", kind: "wallet" }], error: null })
    : rpc(name);
  const calls = [];
  const malformed = "El saldo es $ 5.";
  const model = { async chat(params) {
    calls.push(params);
    const usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0 };
    return calls.length === 1 ? { toolCalls: ["consultar_saldos", "buscar_movimientos"].map((name) => ({
      id: name, type: "function", function: { name, arguments: "{}" },
    })), usage } : { content: malformed, toolCalls: [], finishReason: "stop", usage };
  } };
  const ctx = { client: env.client, userId: USER_ID, requestId: randomUUID(), now: NOW, aiClient: model };
  const res = await procesarMensaje(ctx, "Mostrame mis saldos y mis últimos movimientos");
  assert.equal(calls.length, 2);
  assert.doesNotMatch(JSON.stringify(calls[1].messages), new RegExp(note));
  assert.match(res.reply, new RegExp(note));
  assert.notEqual(res.reply, malformed);
  assert.match(res.reply, /\$ 731,20/);
});

test("consulta de suscripciones sin gastos fijos no confunde movimientos con suscripciones ni duplica la aclaración", async () => {
  const catSub = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const runWithSynthesis = async (synthesisText) => {
    const env = makeMemEnv([
      { id: randomUUID(), user_id: USER_ID, kind: "expense", amount: "7.14", currency_code: "USD", account_id: ACC_MP, category_id: catSub, note: "Nube", occurred_at: "2026-12-04T12:00:00-03:00", created_at: "2026-12-04T12:00:00-03:00", fixed_expense_id: null },
      { id: randomUUID(), user_id: USER_ID, kind: "expense", amount: "10.00", currency_code: "USD", account_id: ACC_MP, category_id: catSub, note: "Música", occurred_at: "2026-12-06T12:00:00-03:00", created_at: "2026-12-06T12:00:00-03:00", fixed_expense_id: null },
    ]);
    const originalFrom = env.client.from;
    env.client.from = (table) => {
      if (table !== "categories") return originalFrom(table);
      const chain = {
        select: () => chain,
        eq: () => chain,
        order: () => chain,
        range: () => chain,
        then: (res, rej) => Promise.resolve({
          data: [
            { id: CAT_COMIDA, user_id: USER_ID, name: "Comida", kind: "expense", created_at: "2026-01-01T00:00:00Z" },
            { id: catSub, user_id: USER_ID, name: "Suscripciones", kind: "expense", created_at: "2026-01-01T00:00:00Z" },
          ],
          error: null,
        }).then(res, rej),
      };
      return chain;
    };
    env.client.rpc = async (name) => {
      if (name === "assistant_aggregate") {
        return { data: [{ currency_code: "USD", group_key: null, group_label: null, movement_count: 2, value: "17.14" }], error: null };
      }
      return { data: [], error: null };
    };
    let calls = 0;
    const usage = { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 };
    const aiClient = {
      async chat() {
        calls++;
        if (calls === 1) {
          return {
            toolCalls: [
              { id: "c1", type: "function", function: { name: "calcular", arguments: JSON.stringify({ medida: "suma", tipo: "expense", categorias: ["Suscripciones"], mes: "2026-12" }) } },
              { id: "c2", type: "function", function: { name: "buscar_movimientos", arguments: JSON.stringify({ categoria: "Suscripciones", mes: "2026-12" }) } },
            ],
            usage,
          };
        }
        return { content: synthesisText, toolCalls: [], finishReason: "stop", usage };
      },
    };
    return procesarMensaje(
      { client: env.client, userId: USER_ID, requestId: randomUUID(), now: NOW, aiClient },
      "¿Cuántas suscripciones tengo actualmente?",
    );
  };

  // 1) Synthesis falsely calls 2 movements "2 suscripciones registradas" -> rejected, falls back to deterministic reply
  const badCount = await runWithSynthesis("Tenés 2 suscripciones registradas, que suman US$ 17,14 en total.\n\nNo puedo confirmarte fechas de vencimiento.");
  assert.doesNotMatch(badCount.reply, /2 suscripciones registradas/i);
  assert.match(badCount.reply, /2 movimientos/);
  assert.equal((badCount.reply.match(/no puedo confirmar/gi) ?? []).length, 1);

  // 2) Synthesis correctly describes 2 gastos and clarifies once -> kept without duplicating disclaimer
  const goodSynthesis = await runWithSynthesis("En lo que va de diciembre registraste 2 gastos en Suscripciones por US$ 17,14. No puedo confirmar cuáles siguen activas.");
  assert.match(goodSynthesis.reply, /2 gastos en Suscripciones/);
  assert.equal((goodSynthesis.reply.match(/no puedo confirmar/gi) ?? []).length, 1);

  // 3) Synthesis adds an unrelated "no puedo confirmar" -> falls back so it never emits two disclaimers
  const otherDisclaimer = await runWithSynthesis("En lo que va de diciembre registraste 2 gastos en Suscripciones por US$ 17,14. No puedo confirmarte fechas de vencimiento.");
  assert.equal((otherDisclaimer.reply.match(/no puedo confirmar/gi) ?? []).length, 1);
  assert.match(otherDisclaimer.reply, /siguen activas/);

  // 4) Synthesis repeats "no puedo decirte / no puedo confirmar" twice -> falls back to single disclaimer
  const repeatedDisclaimer = await runWithSynthesis("No puedo decirte cuántas suscripciones tenés activas. En Suscripciones hay 2 movimientos por US$ 17,14. No puedo confirmar cuáles siguen activas.");
  assert.equal((repeatedDisclaimer.reply.match(/no puedo (?:decirte|confirmar)/gi) ?? []).length, 1);
  assert.match(repeatedDisclaimer.reply, /2 movimientos/);
});
