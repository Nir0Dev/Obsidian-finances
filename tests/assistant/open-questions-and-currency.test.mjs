import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { procesarMensaje } from "../../src/features/assistant/engine.ts";
import { createOpenRouterClient } from "../../src/features/assistant/openrouter.ts";

const USER_ID = "user_open";
const NOW = new Date("2026-12-25T15:00:00-03:00");
const ACC_ARS = "11111111-1111-4111-8111-111111111111";
const ACC_USD = "22222222-2222-4222-8222-222222222222";
const CAT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const usage = { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 };

function fakeClient(tables, updates = []) {
  return {
    from(table) {
      const builder = {
        update(values) { updates.push(values); return builder; },
        maybeSingle: async () => ({ data: tables[table]?.[0] ?? null, error: null }),
        then: (resolve) => resolve({ data: tables[table] ?? [], error: null }),
      };
      for (const m of ["select", "eq", "in", "order", "limit", "range", "gte", "lt", "not", "is"]) builder[m] = () => builder;
      return builder;
    },
    rpc: async () => ({ data: [{ account_id: ACC_ARS, name: "Mercado Pago", kind: "wallet", currency_code: "ARS", opening_balance: "0.00", balance: "94700.00" }], error: null }),
  };
}

const call = (name, args = {}) => ({ content: null, toolCalls: [{ id: "c1", type: "function", function: { name, arguments: JSON.stringify(args) } }], usage, usedFallback: false, latencyMs: 1 });

test("pregunta abierta: pide margen suficiente y descarta una respuesta cortada", async () => {
  for (const [finishReason, expected] of [["length", /El saldo de Mercado Pago es ARS 94\.700,00/], ["stop", /^Conviene revisar/]]) {
    const seen = [];
    const aiClient = {
      async chat(params) {
        seen.push(params);
        return seen.length === 1 ? call("consultar_saldos") : { content: "Conviene revisar los gastos de", toolCalls: [], finishReason, usage, usedFallback: false, latencyMs: 1 };
      },
    };
    const res = await procesarMensaje({ client: fakeClient({ accounts: [], categories: [] }), userId: USER_ID, requestId: randomUUID(), now: NOW, aiClient }, "¿En qué podría gastar menos?");
    assert.equal(seen.length, 2);
    assert.ok(seen[1].maxTokens >= 3000);
    assert.match(res.reply, expected);
  }
});

test("openrouter: informa el motivo de corte", async () => {
  const client = createOpenRouterClient({
    apiKey: "test",
    fetchImpl: async () => new Response(JSON.stringify({ choices: [{ finish_reason: "length", message: { content: "x" } }] })),
  });
  assert.equal((await client.chat({ messages: [] })).finishReason, "length");
});

test("corregir: no pasa un movimiento a una cuenta en otra moneda y explica qué hacer", async () => {
  const id = randomUUID();
  const updates = [];
  const client = fakeClient({
    accounts: [
      { id: ACC_ARS, name: "Mercado Pago", kind: "wallet", currency_code: "ARS", opening_balance: "0.00" },
      { id: ACC_USD, name: "Caja USD", kind: "bank", currency_code: "USD", opening_balance: "0.00" },
    ],
    categories: [{ id: CAT, name: "Comida", kind: "expense" }],
    transactions: [{ id, kind: "expense", amount: "900.00", currency_code: "ARS", account_id: ACC_ARS, category_id: CAT, note: "Agua", occurred_at: "2026-12-25T15:00:00Z" }],
  }, updates);
  const res = await procesarMensaje({
    client, userId: USER_ID, requestId: randomUUID(), now: NOW,
    aiClient: { chat: async () => call("corregir_movimiento", { cuenta: "Caja USD" }) },
    findOperation: async () => ({ request_id: id, transaction_id: id, created_at: NOW.toISOString() }),
  }, "Pasalo a Caja USD");
  assert.match(res.reply, /otra moneda/);
  assert.equal(res.didMutate, false);
  assert.equal(updates.length, 0);
});

test("texto del modelo: descarta llamadas internas filtradas y quita Markdown, con y sin función", async () => {
  const leaked = '<｜DSML｜ calls>\n<｜DSML｜ invoke name="calcular">\n</｜DSML｜ invoke>\n</｜DSML｜ calls>';
  const ask = async (answers) => {
    let i = 0;
    const aiClient = { chat: async () => answers[i++] };
    return (await procesarMensaje({ client: fakeClient({ accounts: [], categories: [] }), userId: USER_ID, requestId: randomUUID(), now: NOW, aiClient }, "¿En qué podría gastar menos?")).reply;
  };
  const text = (content) => ({ content, toolCalls: [], finishReason: "stop", usage, usedFallback: false, latencyMs: 1 });
  assert.match(await ask([call("consultar_saldos"), text(leaked)]), /El saldo de Mercado Pago/);
  assert.match(await ask([call("consultar_saldos"), text('<tool_call>{"name":"calcular"}</tool_call>')]), /El saldo de Mercado Pago/);
  assert.match(await ask([text(leaked)]), /^No pude ejecutar/);
  assert.equal(await ask([call("consultar_saldos"), text("## Consejo\n- **Comida:** revisala")]), "Consejo\n- Comida: revisala");
});
