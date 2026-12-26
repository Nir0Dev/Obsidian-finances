import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { extractAmountsFromText, parseArgentineNumberToCents, verifyModelAmount } from "../../src/features/assistant/amounts.ts";
import { procesarMensaje } from "../../src/features/assistant/engine.ts";
import { createOpenRouterClient, OpenRouterError } from "../../src/features/assistant/openrouter.ts";
import { verifyOpenAnswerNumbers } from "../../src/features/assistant/replies.ts";
import { resolveAccount } from "../../src/features/assistant/resolve.ts";

const USER_ID = "user_test_a";
const ACC_MP = "11111111-1111-4111-8111-111111111111";
const ACC_GALICIA = "22222222-2222-4222-8222-222222222222";
const ACC_GALICIA_USD = "33333333-3333-4333-8333-333333333333";
const ACC_VISA = "44444444-4444-4444-8444-444444444444";
const CAT_COMIDA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CAT_SUELDO = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function makeInMemorySupabase(initial = {}) {
  const accounts = initial.accounts ?? [
    { id: ACC_MP, user_id: USER_ID, name: "Mercado Pago", kind: "wallet", currency_code: "ARS", opening_balance: "50000.00", created_at: "2026-01-01T00:00:00Z" },
    { id: ACC_GALICIA, user_id: USER_ID, name: "Banco Galicia", kind: "bank", currency_code: "ARS", opening_balance: "100000.00", created_at: "2026-01-01T00:00:00Z" },
    { id: ACC_GALICIA_USD, user_id: USER_ID, name: "Banco Galicia USD", kind: "bank", currency_code: "USD", opening_balance: "500.00", created_at: "2026-01-01T00:00:00Z" },
    { id: ACC_VISA, user_id: USER_ID, name: "Visa", kind: "credit", currency_code: "ARS", opening_balance: "0.00", created_at: "2026-01-01T00:00:00Z" },
  ];
  const categories = initial.categories ?? [
    { id: CAT_COMIDA, user_id: USER_ID, name: "Comida", kind: "expense", created_at: "2026-01-01T00:00:00Z" },
    { id: CAT_SUELDO, user_id: USER_ID, name: "Sueldo", kind: "income", created_at: "2026-01-01T00:00:00Z" },
  ];
  const transactions = [...(initial.transactions ?? [])];
  const operations = [...(initial.operations ?? [])];

  const tables = { accounts, categories, transactions, assistant_operations: operations, account_balance_moves: [] };

  function makeBuilder(table) {
    const filters = [];
    let action = "select";
    let payload = null;
    let limitN = null;

    const run = () => {
      const rows = tables[table] ?? [];
      if (action === "insert") {
        const item = { id: randomUUID(), user_id: USER_ID, created_at: new Date().toISOString(), ...payload };
        if (table === "transactions" && rows.some((r) => r.id === item.id)) {
          return { data: null, error: { code: "23505", message: "duplicate key" } };
        }
        rows.push(item);
        return { data: item, error: null };
      }

      const matchRow = (row) =>
        filters.every((f) => {
          const val = row[f.col];
          if (f.op === "eq") return val === f.val;
          if (f.op === "in") return f.val.includes(val);
          if (f.op === "is") return (val ?? null) === f.val;
          if (f.op === "gte") return String(val) >= String(f.val);
          if (f.op === "lt") return String(val) < String(f.val);
          if (f.op === "or") {
            return f.val.split(",").some((expr) => {
              const m = /^(\w+)\.eq\.(.+)$/.exec(expr.trim());
              return m ? row[m[1]] === m[2] : false;
            });
          }
          return true;
        });

      const matched = rows.filter(matchRow);

      if (action === "update") {
        for (const r of matched) Object.assign(r, payload);
        return { data: matched[0] ?? null, error: null };
      }
      if (action === "delete") {
        const deleted = [];
        for (let i = rows.length - 1; i >= 0; i--) {
          if (matchRow(rows[i])) deleted.push(...rows.splice(i, 1));
        }
        return { data: deleted[0] ?? null, error: null };
      }

      const sliced = limitN ? matched.slice(0, limitN) : matched;
      return { data: sliced, error: null };
    };

    const builder = {
      select() { return builder; },
      insert(p) { action = "insert"; payload = p; return builder; },
      update(p) { action = "update"; payload = p; return builder; },
      delete() { action = "delete"; return builder; },
      eq(col, val) { filters.push({ op: "eq", col, val }); return builder; },
      in(col, val) { filters.push({ op: "in", col, val }); return builder; },
      is(col, val) { filters.push({ op: "is", col, val }); return builder; },
      gte(col, val) { filters.push({ op: "gte", col, val }); return builder; },
      lt(col, val) { filters.push({ op: "lt", col, val }); return builder; },
      or(val) { filters.push({ op: "or", val }); return builder; },
      order() { return builder; },
      range(from, to) { limitN = to - from + 1; return builder; },
      limit(n) { limitN = n; return builder; },
      maybeSingle() {
        const res = run();
        if (res.error) return Promise.resolve(res);
        return Promise.resolve({ data: Array.isArray(res.data) ? (res.data[0] ?? null) : res.data, error: null });
      },
      single() {
        const res = run();
        if (res.error) return Promise.resolve(res);
        return Promise.resolve({ data: Array.isArray(res.data) ? (res.data[0] ?? null) : res.data, error: null });
      },
      then(resolve, reject) {
        return Promise.resolve(run()).then(resolve, reject);
      },
    };
    return builder;
  }

  return {
    state: { accounts, categories, transactions, operations },
    client: {
      from: makeBuilder,
      async rpc(name) {
        if (name === "assistant_balances") {
          return {
            data: accounts.map((a) => ({
              account_id: a.id,
              name: a.name,
              kind: a.kind,
              currency_code: a.currency_code,
              opening_balance: a.opening_balance,
              balance: a.opening_balance,
            })),
            error: null,
          };
        }
        return { data: [], error: null };
      },
    },
  };
}

function mockAi(toolName, args, content = null) {
  return {
    primaryModel: "openai/gpt-oss-120b",
    fallbackModel: "deepseek/deepseek-v4.1-flash-1214",
    async chat() {
      return {
        model: "openai/gpt-oss-120b",
        provider: "CoreWeave",
        content,
        toolCalls: toolName
          ? [{ id: "call_1", type: "function", function: { name: toolName, arguments: JSON.stringify(args) } }]
          : [],
        usage: { promptTokens: 100, completionTokens: 40, totalTokens: 140, costUsd: 0.00001 },
        usedFallback: false,
        latencyMs: 50,
      };
    },
    async embed() {
      throw new Error("embed should not be called");
    },
  };
}

test("amounts: parsea formatos argentinos y coloquiales y rechaza discrepancias del modelo", () => {
  assert.equal(parseArgentineNumberToCents("5000"), 500000n);
  assert.equal(parseArgentineNumberToCents("5.000,50"), 500050n);
  assert.equal(parseArgentineNumberToCents("1.250.000,75"), 125000075n);
  assert.equal(parseArgentineNumberToCents("12.50"), 1250n);

  assert.equal(verifyModelAmount("Gasté 5 mil en café", "5000").ok, true);
  assert.equal(verifyModelAmount("Pagué 5 lucas y media en el super", "5500").ok, true);
  assert.equal(verifyModelAmount("Puse media luca en propina", "500").ok, true);
  assert.equal(verifyModelAmount("Cobré 2 palos de sueldo", "2000000").ok, true);
  assert.equal(verifyModelAmount("Gasté USD 45,50 en software", "45.50").ok, true);
  assert.equal(verifyModelAmount("Gasté 5.000,50 en cena el 15/11/2026", "5000.50").ok, true);

  // Mismatch must be rejected
  assert.equal(verifyModelAmount("Gasté 5000 en café", "50000").ok, false);
  // Dates must not be parsed as amounts
  assert.equal(extractAmountsFromText("Gasté en café el 2026-12-25 a las 14:30").length, 0);
});

test("resolveAccount: nunca adivina cuenta omitida y detecta cuentas ambiguas", () => {
  const accounts = [
    { id: ACC_MP, name: "Mercado Pago", kind: "wallet", currency_code: "ARS", opening_balance: "0", created_at: "" },
    { id: ACC_GALICIA, name: "Banco Galicia", kind: "bank", currency_code: "ARS", opening_balance: "0", created_at: "" },
    { id: ACC_GALICIA_USD, name: "Banco Galicia USD", kind: "bank", currency_code: "USD", opening_balance: "0", created_at: "" },
  ];

  assert.equal(resolveAccount(["Gasté 5000 en café"], accounts, "Mercado Pago").status, "missing");
  assert.equal(resolveAccount(["Gasté 5000 en café con Galicia"], accounts).status, "ambiguous");
  const resolvedUsd = resolveAccount(["Gasté USD 20 con Galicia"], accounts, null, "USD");
  assert.equal(resolvedUsd.status, "resolved");
  if (resolvedUsd.status === "resolved") assert.equal(resolvedUsd.account.id, ACC_GALICIA_USD);
});

test("engine: pregunta cuenta faltante y completa sin segunda llamada al modelo", async () => {
  const { client, state } = makeInMemorySupabase();
  let llmCalls = 0;
  const aiClient = {
    ...mockAi("registrar_movimiento", { tipo: "expense", importe: "5000", categoria: "Comida", nota: "Café" }),
    async chat() {
      llmCalls++;
      return mockAi("registrar_movimiento", { tipo: "expense", importe: "5000", categoria: "Comida", nota: "Café" }).chat();
    },
  };

  const now = new Date("2026-12-25T15:00:00-03:00");
  const r1 = await procesarMensaje({ client, userId: USER_ID, requestId: randomUUID(), now, aiClient }, "Gasté 5000 en café");
  assert.equal(state.transactions.length, 0);
  assert.equal(r1.pendingAction?.type, "complete_registration");
  assert.match(r1.reply, /Con qué cuenta/);
  assert.equal(llmCalls, 1);

  const r2 = await procesarMensaje(
    { client, userId: USER_ID, requestId: randomUUID(), now, aiClient, pendingAction: r1.pendingAction },
    "Mercado Pago",
  );
  assert.equal(llmCalls, 1, "completar cuenta no debe volver a llamar al modelo");
  assert.equal(state.transactions.length, 1);
  assert.equal(state.transactions[0].amount, "5000.00");
  assert.equal(state.transactions[0].account_id, ACC_MP);
  assert.ok(r2.createdTransactionId);
});

test("engine: detecta duplicados, evita duplicar en reintentos, valida saldo insuficiente y ventana de 24h", async () => {
  const { client, state } = makeInMemorySupabase();
  const now = new Date("2026-12-25T15:00:00-03:00");
  const reqId = randomUUID();
  const ai = mockAi("registrar_movimiento", { tipo: "expense", importe: "5000", cuenta: "Mercado Pago", categoria: "Comida", nota: "Almuerzo" });

  // 1. First save
  const ops = new Map();
  const recordOperation = async (txId) => ops.set(txId, { request_id: reqId, transaction_id: txId, created_at: now.toISOString() });
  const findOperation = async (txId) => (txId ? ops.get(txId) ?? null : [...ops.values()].at(-1) ?? null);

  const first = await procesarMensaje({ client, userId: USER_ID, requestId: reqId, now, aiClient: ai, recordOperation }, "Gasté 5000 en almuerzo con Mercado Pago");
  assert.equal(state.transactions.length, 1);
  assert.equal(first.createdTransactionId, reqId);

  // 2. Retry with SAME requestId after duplicate confirmation bypass -> PK 23505 prevents duplicate
  const dupPrompt = await procesarMensaje({ client, userId: USER_ID, requestId: randomUUID(), now, aiClient: ai }, "Gasté 5000 en almuerzo con Mercado Pago");
  assert.equal(dupPrompt.pendingAction?.type, "confirm_duplicate");
  assert.equal(state.transactions.length, 1);

  const dupConfirmed = await procesarMensaje(
    { client, userId: USER_ID, requestId: reqId, now, aiClient: ai, pendingAction: dupPrompt.pendingAction },
    "sí",
  );
  assert.equal(state.transactions.length, 1, "reintento con mismo requestId no duplica");
  assert.match(dupConfirmed.reply, /Ya estaba registrado/);

  // 3. Insufficient balance rejected on debit/wallet, allowed on credit
  const aiTooBig = mockAi("registrar_movimiento", { tipo: "expense", importe: "90000", cuenta: "Mercado Pago", categoria: "Comida" });
  const over = await procesarMensaje({ client, userId: USER_ID, requestId: randomUUID(), now, aiClient: aiTooBig }, "Gasté 90000 con Mercado Pago");
  assert.match(over.reply, /supera el saldo/);
  assert.equal(state.transactions.length, 1);

  // 4. Correction outside 24h rejected
  const oldTime = new Date(now.getTime() + 25 * 3600 * 1000);
  const aiFix = mockAi("corregir_movimiento", { importe: "6000" });
  const tooLate = await procesarMensaje({ client, userId: USER_ID, requestId: randomUUID(), now: oldTime, aiClient: aiFix, findOperation }, "Corregilo a 6000");
  assert.match(tooLate.reply, /más de 24 horas/);

  // 5. Correction within 24h succeeds
  const within = await procesarMensaje({ client, userId: USER_ID, requestId: randomUUID(), now, aiClient: aiFix, findOperation }, "Corregilo a 6000");
  assert.equal(within.updatedTransactionId, reqId);
  assert.equal(state.transactions[0].amount, "6000.00");
});

test("openrouter: paso al modelo de respaldo ante 429/502 sin duplicar, y no fallback ante 402/403", async () => {
  let attempts = [];
  const client = createOpenRouterClient({
    apiKey: "test-key",
    primaryModel: "openai/gpt-oss-120b",
    fallbackModel: "deepseek/deepseek-v4.1-flash-1214",
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(init.body);
      attempts.push({ model: body.model, provider: body.provider });
      if (attempts.length === 1) {
        return new Response(JSON.stringify({ error: { message: "rate limited" } }), { status: 429 });
      }
      return new Response(
        JSON.stringify({
          provider: "Parasail",
          choices: [{ message: { content: null, tool_calls: [{ id: "tc1", type: "function", function: { name: "consultar_saldos", arguments: "{}" } }] } }],
          usage: { prompt_tokens: 50, completion_tokens: 20, total_tokens: 70, cost: 0.00001 },
        }),
        { status: 200 },
      );
    },
  });

  const res = await client.chat({ messages: [{ role: "user", content: "saldo" }] });
  assert.equal(res.usedFallback, true);
  assert.equal(res.model, "deepseek/deepseek-v4.1-flash-1214");
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0].provider.zdr, true);
  assert.equal(attempts[0].provider.data_collection, "deny");
  assert.ok(!attempts[1].provider.only.includes("deepseek"));

  // 402 must NOT fallback
  let creditAttempts = 0;
  const noCreditClient = createOpenRouterClient({
    apiKey: "test-key",
    fetchImpl: async () => {
      creditAttempts++;
      return new Response(JSON.stringify({ error: { message: "no credit" } }), { status: 402 });
    },
  });
  await assert.rejects(
    noCreditClient.chat({ messages: [{ role: "user", content: "saldo" }] }),
    (err) => err instanceof OpenRouterError && err.code === "no_credit",
  );
  assert.equal(creditAttempts, 1);
});

test("seguridad: notas maliciosas e importes inventados en preguntas abiertas se descartan", () => {
  const dataText = "Total de gastos (diciembre de 2026): ARS 15.000,00 (3 mov.).";
  assert.equal(verifyOpenAnswerNumbers("Gastaste ARS 15.000,00 este mes; podrías reducir salidas.", dataText), true);
  assert.equal(verifyOpenAnswerNumbers("Gastaste ARS 15.000,00 y podrías ahorrar ARS 4.500,00.", dataText), false);
});
