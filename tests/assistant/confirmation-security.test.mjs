import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { procesarMensaje } from "../../src/features/assistant/engine.ts";
import { claimPendingActionRequest } from "../../src/features/assistant/pending-claim.ts";
import { createMigratedTestDb } from "../helpers/pglite-db.mjs";

const USER_A = "user_sec_a";
const USER_B = "user_sec_b";
const ACC_MP = "11111111-1111-4111-8111-111111111111";
const CAT_COMIDA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CAT_SUELDO = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const NOW = new Date("2026-12-26T15:00:00-03:00");

function makeMemEnv(initialTxs = []) {
  const accounts = [
    { id: ACC_MP, user_id: USER_A, name: "Mercado Pago", kind: "wallet", currency_code: "ARS", opening_balance: "100000.00", created_at: "2026-01-01T00:00:00Z" },
  ];
  const categories = [
    { id: CAT_COMIDA, user_id: USER_A, name: "Comida", kind: "expense", created_at: "2026-01-01T00:00:00Z" },
    { id: CAT_SUELDO, user_id: USER_A, name: "Sueldo", kind: "income", created_at: "2026-01-01T00:00:00Z" },
  ];
  const transactions = [...initialTxs];
  const tables = { accounts, categories, transactions, assistant_memories: [], account_balance_moves: [] };
  let aggCalled = 0;

  function from(table) {
    const filters = [];
    let action = "select";
    let payload = null;
    let limitN = null;
    const run = () => {
      const rows = tables[table] ?? [];
      if (action === "insert") {
        const item = { id: randomUUID(), user_id: USER_A, created_at: NOW.toISOString(), fixed_expense_id: null, ...payload };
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
        return Promise.resolve({ data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: null });
      },
      single() { return b.maybeSingle(); },
      then(res, rej) { return Promise.resolve(run()).then(res, rej); },
    };
    return b;
  }

  return {
    transactions,
    get aggCalled() { return aggCalled; },
    client: {
      from,
      async rpc(name, args) {
        if (name === "assistant_aggregate") {
          aggCalled++;
          const ids = new Set(args.p_transaction_ids ?? []);
          const selected = transactions.filter((t) => t.user_id === USER_A && ids.has(t.id));
          if (!selected.length) return { data: [], error: null };
          const sum = selected.reduce((s, t) => s + Number(t.amount), 0);
          return { data: [{ currency_code: "ARS", group_key: null, group_label: null, movement_count: selected.length, value: sum.toFixed(2) }], error: null };
        }
        return { data: [], error: null };
      },
    },
  };
}

test("SQL: authenticated no puede insertar ni borrar mensajes propios ni ajenos, pero sí leer los suyos", async () => {
  const db = await createMigratedTestDb();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const login = async (sub) => {
    await db.exec("reset role; set role authenticated");
    await q("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub, role: "authenticated" })]);
  };
  try {
    await db.exec("reset role; set role service_role");
    await q("insert into assistant_messages(user_id,role,content) values($1,'assistant','Mensaje de A')", [USER_A]);
    await q("insert into assistant_messages(user_id,role,content) values($1,'assistant','Mensaje de B')", [USER_B]);

    await login(USER_A);
    const own = await q("select content from assistant_messages");
    assert.deepEqual(own.map((r) => r.content), ["Mensaje de A"]);

    await assert.rejects(q("insert into assistant_messages(user_id,role,content) values($1,'assistant','Forjado')", [USER_A]), /permission denied/);
    await assert.rejects(q("insert into assistant_messages(user_id,role,content) values($1,'assistant','Forjado B')", [USER_B]), /permission denied/);
    await assert.rejects(q("delete from assistant_messages where user_id=$1", [USER_A]), /permission denied/);
    await assert.rejects(q("delete from assistant_messages where user_id=$1", [USER_B]), /permission denied/);
    await assert.rejects(q("update assistant_messages set content='Editado' where user_id=$1", [USER_A]), /permission denied/);
  } finally {
    await db.close();
  }
});

test("confirm_undo rechaza movimientos manuales o de más de 24h y solo borra los creados por el asistente en <24h", async () => {
  const manualTxId = randomUUID();
  const oldTxId = randomUUID();
  const freshTxId = randomUUID();
  const env = makeMemEnv([
    { id: manualTxId, user_id: USER_A, kind: "expense", amount: "1000.00", currency_code: "ARS", account_id: ACC_MP, category_id: CAT_COMIDA, note: "Manual", occurred_at: NOW.toISOString(), created_at: NOW.toISOString(), fixed_expense_id: null },
    { id: oldTxId, user_id: USER_A, kind: "expense", amount: "2000.00", currency_code: "ARS", account_id: ACC_MP, category_id: CAT_COMIDA, note: "Viejo", occurred_at: "2026-12-24T10:00:00-03:00", created_at: "2026-12-24T10:00:00-03:00", fixed_expense_id: null },
    { id: freshTxId, user_id: USER_A, kind: "expense", amount: "3000.00", currency_code: "ARS", account_id: ACC_MP, category_id: CAT_COMIDA, note: "Reciente", occurred_at: NOW.toISOString(), created_at: NOW.toISOString(), fixed_expense_id: null },
  ]);

  const makePendingUndo = (transactionId) => ({
    type: "confirm_undo",
    actionId: randomUUID(),
    transactionId,
    kind: "expense",
    amount: "1000.00",
    currency: "ARS",
    accountName: "Mercado Pago",
    note: "Test",
    dateISO: "2026-12-26",
  });

  // 1) Manual movement (findOperation returns null) -> rejected, NOT deleted
  const rManual = await procesarMensaje(
    {
      client: env.client,
      userId: USER_A,
      requestId: randomUUID(),
      now: NOW,
      pendingAction: makePendingUndo(manualTxId),
      findOperation: async () => null,
    },
    "sí",
  );
  assert.equal(rManual.didMutate, false);
  assert.match(rManual.reply, /últimas 24 horas/i);
  assert.ok(env.transactions.some((t) => t.id === manualTxId), "movimiento manual no debe borrarse");

  // 2) Assistant movement older than 24h -> rejected, NOT deleted
  const oldCreatedAt = new Date(NOW.getTime() - 25 * 60 * 60 * 1000).toISOString();
  const rOld = await procesarMensaje(
    {
      client: env.client,
      userId: USER_A,
      requestId: randomUUID(),
      now: NOW,
      pendingAction: makePendingUndo(oldTxId),
      findOperation: async (id) => (id === oldTxId ? { request_id: oldTxId, transaction_id: oldTxId, created_at: oldCreatedAt } : null),
    },
    "sí",
  );
  assert.equal(rOld.didMutate, false);
  assert.match(rOld.reply, /más de 24 horas/i);
  assert.ok(env.transactions.some((t) => t.id === oldTxId), "movimiento de >24h no debe borrarse");

  // 3) Valid assistant movement within 24h -> deleted
  const rFresh = await procesarMensaje(
    {
      client: env.client,
      userId: USER_A,
      requestId: randomUUID(),
      now: NOW,
      pendingAction: makePendingUndo(freshTxId),
      findOperation: async (id) => (id === freshTxId ? { request_id: freshTxId, transaction_id: freshTxId, created_at: NOW.toISOString() } : null),
    },
    "sí",
  );
  assert.equal(rFresh.didMutate, true);
  assert.equal(rFresh.deletedTransactionId, freshTxId);
  assert.ok(!env.transactions.some((t) => t.id === freshTxId));
});

test("confirm_duplicate y complete_registration rechazan borradores inválidos sin registrar nada", async () => {
  const env = makeMemEnv();
  const invalidDuplicateDrafts = [
    { kind: "expense", amount: "-500", accountId: ACC_MP, accountName: "Mercado Pago", categoryId: CAT_COMIDA, categoryName: "Comida", dateISO: "2026-12-26", note: null, currency: "ARS" },
    { kind: "expense", amount: "0", accountId: ACC_MP, accountName: "Mercado Pago", categoryId: CAT_COMIDA, categoryName: "Comida", dateISO: "2026-12-26", note: null, currency: "ARS" },
    { kind: "expense", amount: "500", accountId: ACC_MP, accountName: "Mercado Pago", categoryId: CAT_COMIDA, categoryName: "Comida", dateISO: "2026-02-30", note: null, currency: "ARS" },
    { kind: "expense", amount: "500", accountId: ACC_MP, accountName: "Mercado Pago", categoryId: CAT_COMIDA, categoryName: "Comida", dateISO: "2026-12-26", note: null, currency: "EUR" },
    { kind: "transfer", amount: "500", accountId: ACC_MP, accountName: "Mercado Pago", categoryId: CAT_COMIDA, categoryName: "Comida", dateISO: "2026-12-26", note: null, currency: "ARS" },
    { kind: "expense", amount: "500", accountId: ACC_MP, accountName: "Mercado Pago", categoryId: CAT_SUELDO, categoryName: "Sueldo", dateISO: "2026-12-26", note: null, currency: "ARS" },
  ];

  for (const draft of invalidDuplicateDrafts) {
    const res = await procesarMensaje(
      {
        client: env.client,
        userId: USER_A,
        requestId: randomUUID(),
        now: NOW,
        pendingAction: { type: "confirm_duplicate", actionId: randomUUID(), draft },
      },
      "sí",
    );
    assert.equal(res.didMutate, false);
    assert.equal(res.createdTransactionId, undefined);
  }
  assert.equal(env.transactions.length, 0);

  const invalidCompleteDrafts = [
    { kind: "expense", amount: "-10", currency: "ARS", categoryHint: "Comida", dateISO: "2026-12-26", note: "Café", originalUserText: "café" },
    { kind: "expense", amount: "100", currency: "GBP", categoryHint: "Comida", dateISO: "2026-12-26", note: "Café", originalUserText: "café" },
    { kind: "expense", amount: "100", currency: "ARS", categoryHint: "Comida", dateISO: "2026-13-01", note: "Café", originalUserText: "café" },
  ];
  for (const draft of invalidCompleteDrafts) {
    const res = await procesarMensaje(
      {
        client: env.client,
        userId: USER_A,
        requestId: randomUUID(),
        now: NOW,
        pendingAction: { type: "complete_registration", actionId: randomUUID(), draft, candidateAccountIds: [ACC_MP] },
      },
      "Mercado Pago",
    );
    assert.equal(res.didMutate, false);
    assert.match(res.reply, /no son válidos/i);
  }
  assert.equal(env.transactions.length, 0);
});

test("confirm_concept_aggregate solo usa movimientos propios y rechaza payloads inválidos", async () => {
  const foreignTxId = randomUUID();
  const env = makeMemEnv([
    { id: foreignTxId, user_id: USER_B, kind: "expense", amount: "9999.00", currency_code: "ARS", account_id: ACC_MP, category_id: CAT_COMIDA, note: "Ajeno", occurred_at: NOW.toISOString(), created_at: NOW.toISOString(), fixed_expense_id: null },
  ]);

  const resForeign = await procesarMensaje(
    {
      client: env.client,
      userId: USER_A,
      requestId: randomUUID(),
      now: NOW,
      pendingAction: {
        type: "confirm_concept_aggregate",
        actionId: randomUUID(),
        concept: "salidas",
        transactionIds: [foreignTxId],
        measure: "suma",
        kind: "expense",
        groupBy: "ninguno",
        from: null,
        to: null,
        currency: null,
        periodLabel: null,
      },
    },
    "sí",
  );
  assert.equal(env.aggCalled, 0, "no debe calcular sobre movimientos ajenos");
  assert.match(resForeign.reply, /ya no están disponibles/i);

  const resBadShape = await procesarMensaje(
    {
      client: env.client,
      userId: USER_A,
      requestId: randomUUID(),
      now: NOW,
      pendingAction: {
        type: "confirm_concept_aggregate",
        actionId: randomUUID(),
        concept: "salidas",
        transactionIds: ["not-a-uuid"],
        measure: "suma",
        kind: "expense",
        groupBy: "ninguno",
        from: null,
        to: null,
        currency: null,
        periodLabel: null,
      },
    },
    "sí",
  );
  assert.equal(env.aggCalled, 0);
  assert.match(resBadShape.reply, /no son válidos/i);
});

test("claimPendingActionRequest falla cerrado si assistant_claim_request devuelve error", async () => {
  const errService = {
    async rpc() {
      return { data: null, error: { message: "db error" } };
    },
  };
  const errRes = await claimPendingActionRequest(errService, USER_A, randomUUID());
  assert.equal(errRes.status, "error");
  assert.match(errRes.error, /confirmación pendiente/i);

  const dupService = {
    async rpc() {
      return { data: [{ claimed: false, status: "completed" }], error: null };
    },
  };
  assert.equal((await claimPendingActionRequest(dupService, USER_A, randomUUID())).status, "already_handled");

  const okService = {
    async rpc() {
      return { data: [{ claimed: true, status: "processing" }], error: null };
    },
  };
  assert.equal((await claimPendingActionRequest(okService, USER_A, randomUUID())).status, "claimed");

  const emptyService = { rpc: async () => ({ data: [], error: null }) };
  assert.equal((await claimPendingActionRequest(emptyService, USER_A, randomUUID())).status, "error");
});
