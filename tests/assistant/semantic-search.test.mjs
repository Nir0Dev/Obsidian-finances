import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { procesarMensaje } from "../../src/features/assistant/engine.ts";
import { buildTransactionIndexText, formatPgVector, hashIndexText, syncUserEmbeddings } from "../../src/features/assistant/embeddings.ts";
import { createMigratedTestDb } from "../helpers/pglite-db.mjs";

function unitVec(axis, secondaryAxis = null, secondaryWeight = 0) {
  const v = new Array(1024).fill(0);
  v[axis] = 1;
  if (secondaryAxis !== null) {
    v[secondaryAxis] = secondaryWeight;
    const norm = Math.hypot(1, secondaryWeight);
    v[axis] /= norm;
    v[secondaryAxis] /= norm;
  }
  return v;
}

test("embeddings: solo indexa nota + categoría (nunca importes, cuentas ni fechas) y omite sin cambios por hash", () => {
  const txt = buildTransactionIndexText("Birra con amigos", "Entretenimiento");
  assert.equal(txt, "Birra con amigos · Entretenimiento");
  assert.equal(hashIndexText("Birra con amigos · Entretenimiento"), hashIndexText("  birra con amigos · entretenimiento "));
});

test("búsqueda semántica SQL + confirmación de cálculo por concepto coincide con suma SQL exacta y cae a palabras si fallan embeddings", async () => {
  const db = await createMigratedTestDb();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const one = async (sql, params = []) => (await q(sql, params))[0];
  const login = async (sub) => {
    await db.exec("reset role; set role authenticated");
    await q("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub, role: "authenticated" })]);
  };

  try {
    await login("user_sem");
    const acc = (await one("insert into accounts(name,kind,currency_code,opening_balance) values('Mercado Pago','wallet','ARS',100000) returning id")).id;
    const catEnt = (await one("insert into categories(name,kind) values('Entretenimiento','expense') returning id")).id;
    const catCom = (await one("insert into categories(name,kind) values('Comida','expense') returning id")).id;
    const catServ = (await one("insert into categories(name,kind) values('Servicios','expense') returning id")).id;

    const tx1 = (await one("insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',8500.50,'Birras en Palermo con los chicos','2026-12-10T22:00:00-03:00') returning id", [acc, catEnt])).id;
    const tx2 = (await one("insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',12300.25,'Asado del sábado con amigos','2026-12-14T21:00:00-03:00') returning id", [acc, catCom])).id;
    const tx3 = (await one("insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',24000.00,'Factura de luz Edenor','2026-12-12T10:00:00-03:00') returning id", [acc, catServ])).id;

    // Insert deterministic vectors: axis 0 = "salidas con amigos", axis 1 = "servicios"
    await q(
      "insert into assistant_embeddings(source_type,source_id,transaction_id,model,content_hash,content_text,embedding) values('transaction',$1,$1,'baai/bge-m3','h1','Birras en Palermo con los chicos · Entretenimiento',$2::vector)",
      [tx1, formatPgVector(unitVec(0))],
    );
    await q(
      "insert into assistant_embeddings(source_type,source_id,transaction_id,model,content_hash,content_text,embedding) values('transaction',$1,$1,'baai/bge-m3','h2','Asado del sábado con amigos · Comida',$2::vector)",
      [tx2, formatPgVector(unitVec(0, 2, 0.2))],
    );
    await q(
      "insert into assistant_embeddings(source_type,source_id,transaction_id,model,content_hash,content_text,embedding) values('transaction',$1,$1,'baai/bge-m3','h3','Factura de luz Edenor · Servicios',$2::vector)",
      [tx3, formatPgVector(unitVec(1))],
    );

    // Build a minimal PGlite-backed Supabase client adapter for procesarMensaje
    const pgClient = {
      async rpc(name, params = {}) {
        const entries = Object.entries(params).filter(([, v]) => v !== undefined);
        const args = entries.map(([k], i) => `${k} => $${i + 1}`).join(", ");
        const res = await db.query(`select * from public.${name}(${args})`, entries.map(([, v]) => v));
        return { data: res.rows, error: null };
      },
      from(table) {
        const filters = [];
        let limitN = null;
        const run = async () => {
          const vals = [];
          const where = filters.map((f) => {
            if (f.op === "eq") { vals.push(f.val); return `${f.col} = $${vals.length}`; }
            if (f.op === "in") { vals.push(f.val); return `${f.col} = any($${vals.length})`; }
            return "true";
          });
          const sql = `select * from public.${table}${where.length ? " where " + where.join(" and ") : ""}${limitN ? ` limit ${limitN}` : ""}`;
          const res = await db.query(sql, vals);
          return { data: res.rows, error: null };
        };
        const b = {
          select() { return b; },
          eq(c, v) { filters.push({ op: "eq", col: c, val: v }); return b; },
          in(c, v) { filters.push({ op: "in", col: c, val: v }); return b; },
          order() { return b; },
          range(_f, t) { limitN = t + 1; return b; },
          limit(n) { limitN = n; return b; },
          then(res, rej) { return run().then(res, rej); },
        };
        return b;
      },
    };

    let chatCalls = 0;
    let embedCalls = 0;
    const aiClient = {
      primaryModel: "openai/gpt-oss-120b",
      fallbackModel: null,
      async chat() {
        chatCalls++;
        return {
          model: "openai/gpt-oss-120b",
          provider: "CoreWeave",
          content: null,
          toolCalls: [
            {
              id: "c1",
              type: "function",
              function: {
                name: "calcular",
                arguments: JSON.stringify({ medida: "suma", tipo: "expense", concepto: "salidas con amigos" }),
              },
            },
          ],
          usage: { promptTokens: 50, completionTokens: 20, totalTokens: 70, costUsd: 0.00001 },
          usedFallback: false,
          latencyMs: 20,
        };
      },
      async embed() {
        embedCalls++;
        return {
          model: "baai/bge-m3",
          provider: "Parasail",
          vectors: [unitVec(0)],
          usage: { promptTokens: 5, completionTokens: 0, totalTokens: 5, costUsd: 0.000001 },
          latencyMs: 10,
        };
      },
    };

    const now = new Date("2026-12-25T15:00:00-03:00");
    const r1 = await procesarMensaje(
      { client: pgClient, userId: "user_sem", requestId: randomUUID(), now, aiClient, syncEmbeddings: false },
      "¿Cuánto gasté en salidas con amigos?",
    );
    assert.equal(r1.pendingAction?.type, "confirm_concept_aggregate");
    assert.deepEqual([...r1.pendingAction.transactionIds].sort(), [tx1, tx2].sort());
    assert.equal(chatCalls, 1);
    assert.equal(embedCalls, 1);

    // Confirming with "sí" must NOT call LLM or embeddings, and must equal exact SQL sum of confirmed IDs (8500.50 + 12300.25 = 20800.75)
    const r2 = await procesarMensaje(
      { client: pgClient, userId: "user_sem", requestId: randomUUID(), now, aiClient, pendingAction: r1.pendingAction },
      "sí",
    );
    assert.equal(chatCalls, 1, "confirmar con sí no llama al modelo");
    assert.equal(embedCalls, 1);
    assert.match(r2.reply, /\$ 20\.800,75/);
    assert.match(r2.reply, /incluye 2 movimientos que confirmaste/);

    // Verify exact category query does NOT call embeddings at all
    const catAiClient = {
      ...aiClient,
      async chat() {
        return {
          model: "openai/gpt-oss-120b",
          provider: "CoreWeave",
          content: null,
          toolCalls: [{ id: "c2", type: "function", function: { name: "calcular", arguments: JSON.stringify({ medida: "suma", tipo: "expense", categorias: ["Comida"] }) } }],
          usage: { promptTokens: 50, completionTokens: 20, totalTokens: 70, costUsd: 0 },
          usedFallback: false,
          latencyMs: 10,
        };
      },
      async embed() {
        throw new Error("no debe llamar a embeddings para una categoría exacta");
      },
    };
    const rCat = await procesarMensaje(
      { client: pgClient, userId: "user_sem", requestId: randomUUID(), now, aiClient: catAiClient, syncEmbeddings: false },
      "¿Cuánto gasté en Comida?",
    );
    assert.match(rCat.reply, /\$ 12\.300,25/);

    // Verify lexical fallback when embeddings fail
    const failingEmbAi = {
      ...aiClient,
      async chat() {
        return {
          model: "openai/gpt-oss-120b",
          provider: "CoreWeave",
          content: null,
          toolCalls: [{ id: "c3", type: "function", function: { name: "buscar_movimientos", arguments: JSON.stringify({ query: "Edenor" }) } }],
          usage: { promptTokens: 50, completionTokens: 20, totalTokens: 70, costUsd: 0 },
          usedFallback: false,
          latencyMs: 10,
        };
      },
      async embed() {
        throw new Error("embeddings down");
      },
    };
    const rLex = await procesarMensaje(
      { client: pgClient, userId: "user_sem", requestId: randomUUID(), now, aiClient: failingEmbAi, syncEmbeddings: false },
      "Buscá movimientos de Edenor",
    );
    assert.match(rLex.reply, /Edenor/);
    assert.match(rLex.reply, /busqué solo por palabras/);
  } finally {
    await db.close();
  }
});

test("syncUserEmbeddings: sincroniza solo nuevos/modificados y saltea los que conservan el hash", async () => {
  const existing = [];
  let embedBatches = 0;
  const mockClient = {
    from(table) {
      return {
        select() { return this; },
        eq() { return this; },
        in() { return this; },
        order() { return this; },
        range() { return this; },
        limit() { return this; },
        upsert(rows) {
          for (const r of rows) {
            const idx = existing.findIndex((e) => e.source_type === r.source_type && e.source_id === r.source_id);
            if (idx >= 0) existing[idx] = r;
            else existing.push(r);
          }
          return Promise.resolve({ error: null });
        },
        then(res) {
          if (table === "transactions") return Promise.resolve({ data: [{ id: "t1", note: "Café", category_id: "c1" }], error: null }).then(res);
          if (table === "categories") return Promise.resolve({ data: [{ id: "c1", name: "Comida" }], error: null }).then(res);
          if (table === "savings_goals") return Promise.resolve({ data: [{ id: "g1", name: "Viaje" }], error: null }).then(res);
          if (table === "fixed_expenses") return Promise.resolve({ data: [], error: null }).then(res);
          if (table === "assistant_embeddings") return Promise.resolve({ data: [...existing], error: null }).then(res);
          return Promise.resolve({ data: [], error: null }).then(res);
        },
      };
    },
  };
  const aiClient = {
    async embed(texts) {
      embedBatches++;
      return {
        model: "baai/bge-m3",
        provider: "Parasail",
        vectors: texts.map(() => unitVec(0)),
        usage: { promptTokens: texts.length * 4, completionTokens: 0, totalTokens: texts.length * 4, costUsd: 0.000001 },
        latencyMs: 5,
      };
    },
  };

  const first = await syncUserEmbeddings({ client: mockClient, userId: "u1", aiClient });
  assert.equal(first.indexedCount, 2);
  assert.equal(first.skippedCount, 0);
  assert.equal(embedBatches, 1);

  const second = await syncUserEmbeddings({ client: mockClient, userId: "u1", aiClient });
  assert.equal(second.indexedCount, 0);
  assert.equal(second.skippedCount, 2);
  assert.equal(embedBatches, 1);
});
