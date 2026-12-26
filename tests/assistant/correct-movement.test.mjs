import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { correctAssistantMovement } from "../../src/features/assistant/correct-movement.ts";
import { createMigratedTestDb } from "../helpers/pglite-db.mjs";

const USER_A = "user_correct_a";
const USER_B = "user_correct_b";
const NOW = new Date("2026-12-26T15:00:00-03:00");

function makePgliteSupabaseClient(db, userId) {
  async function asUser() {
    await db.exec("reset role; set role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify({ sub: userId, role: "authenticated" }),
    ]);
  }

  function from(table) {
    let action = "select";
    let selectCols = "*";
    let payload = null;
    const wheres = [];
    const orders = [];
    let limitN = null;
    let offsetN = null;

    const buildWhere = (params) => {
      if (wheres.length === 0) return "";
      const clauses = wheres.map((w) => {
        if (w.op === "eq") {
          params.push(w.val);
          return `${w.col} = $${params.length}`;
        }
        if (w.op === "in") {
          if (!w.val.length) return "false";
          const placeholders = w.val.map((v) => {
            params.push(v);
            return `$${params.length}`;
          });
          return `${w.col} in (${placeholders.join(", ")})`;
        }
        if (w.op === "is") {
          return w.val === null ? `${w.col} is null` : `${w.col} is ${w.val}`;
        }
        if (w.op === "gte") {
          params.push(w.val);
          return `${w.col} >= $${params.length}`;
        }
        if (w.op === "lt") {
          params.push(w.val);
          return `${w.col} < $${params.length}`;
        }
        if (w.op === "or") {
          const parts = w.val.split(",").map((expr) => {
            const m = /^(\w+)\.eq\.(.+)$/.exec(expr.trim());
            if (!m) return "false";
            params.push(m[2]);
            return `${m[1]} = $${params.length}`;
          });
          return `(${parts.join(" or ")})`;
        }
        return "true";
      });
      return ` where ${clauses.join(" and ")}`;
    };

    const run = async () => {
      await asUser();
      const params = [];
      try {
        if (action === "insert") {
          const entries = Object.entries(payload).filter(([, v]) => v !== undefined);
          const cols = entries.map(([k]) => k).join(", ");
          const vals = entries.map(([, v]) => {
            params.push(v);
            return `$${params.length}`;
          }).join(", ");
          const res = await db.query(
            `insert into ${table} (${cols}) values (${vals}) returning ${selectCols}`,
            params,
          );
          return { data: res.rows, error: null };
        }
        if (action === "update") {
          const entries = Object.entries(payload).filter(([, v]) => v !== undefined);
          const sets = entries.map(([k, v]) => {
            params.push(v);
            return `${k} = $${params.length}`;
          }).join(", ");
          const whereSql = buildWhere(params);
          const res = await db.query(
            `update ${table} set ${sets}${whereSql} returning ${selectCols}`,
            params,
          );
          return { data: res.rows, error: null };
        }
        if (action === "delete") {
          const whereSql = buildWhere(params);
          const res = await db.query(
            `delete from ${table}${whereSql} returning ${selectCols}`,
            params,
          );
          return { data: res.rows, error: null };
        }
        const whereSql = buildWhere(params);
        const orderSql = orders.length
          ? ` order by ${orders.map((o) => `${o.col} ${o.ascending ? "asc" : "desc"}`).join(", ")}`
          : "";
        const limitSql = limitN !== null ? ` limit ${limitN}` : "";
        const offsetSql = offsetN !== null ? ` offset ${offsetN}` : "";
        const res = await db.query(
          `select ${selectCols} from ${table}${whereSql}${orderSql}${limitSql}${offsetSql}`,
          params,
        );
        return { data: res.rows, error: null };
      } catch (err) {
        return { data: null, error: { code: err?.code ?? "P0001", message: String(err?.message ?? err) } };
      }
    };

    const b = {
      select(cols = "*") { selectCols = cols; return b; },
      insert(p) { action = "insert"; payload = p; return b; },
      update(p) { action = "update"; payload = p; return b; },
      delete() { action = "delete"; return b; },
      eq(col, val) { wheres.push({ op: "eq", col, val }); return b; },
      in(col, val) { wheres.push({ op: "in", col, val }); return b; },
      is(col, val) { wheres.push({ op: "is", col, val }); return b; },
      gte(col, val) { wheres.push({ op: "gte", col, val }); return b; },
      lt(col, val) { wheres.push({ op: "lt", col, val }); return b; },
      or(val) { wheres.push({ op: "or", val }); return b; },
      order(col, opts = {}) { orders.push({ col, ascending: opts.ascending !== false }); return b; },
      range(fromIdx, toIdx) { offsetN = fromIdx; limitN = toIdx - fromIdx + 1; return b; },
      limit(n) { limitN = n; return b; },
      async maybeSingle() {
        const res = await run();
        if (res.error) return res;
        return { data: Array.isArray(res.data) ? (res.data[0] ?? null) : res.data, error: null };
      },
      async single() {
        const res = await run();
        if (res.error) return res;
        const row = Array.isArray(res.data) ? res.data[0] : res.data;
        if (!row) return { data: null, error: { code: "PGRST116", message: "No rows" } };
        return { data: row, error: null };
      },
      then(resolve, reject) {
        return run().then(resolve, reject);
      },
    };
    return b;
  }

  return { from, rpc: async () => ({ data: [], error: null }) };
}

async function seedWorld(db) {
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const one = async (sql, params = []) => (await q(sql, params))[0];
  const login = async (sub) => {
    await db.exec("reset role; set role authenticated");
    await q("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify({ sub, role: "authenticated" }),
    ]);
  };

  // User A accounts & categories
  await login(USER_A);
  const accMpArs = (await one("insert into accounts(name,kind,currency_code,opening_balance) values('Mercado Pago','wallet','ARS',50000.00) returning id")).id;
  const accBankArs = (await one("insert into accounts(name,kind,currency_code,opening_balance) values('Galicia ARS','bank','ARS',40000.00) returning id")).id;
  const accLowArs = (await one("insert into accounts(name,kind,currency_code,opening_balance) values('Efectivo chico','cash','ARS',1000.00) returning id")).id;
  const accUsd = (await one("insert into accounts(name,kind,currency_code,opening_balance) values('Caja USD','bank','USD',500.00) returning id")).id;

  const catComida = (await one("insert into categories(name,kind) values('Comida','expense') returning id")).id;
  const catSuper = (await one("insert into categories(name,kind) values('Supermercado','expense') returning id")).id;
  const catSueldo = (await one("insert into categories(name,kind) values('Sueldo','income') returning id")).id;

  // Assistant movement within 24h (USER_A)
  const txFreshA = (await one(
    "insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',5432.10,'Almuerzo','2026-12-26T12:00:00-03:00') returning id",
    [accMpArs, catComida],
  )).id;

  // Manual movement (USER_A, no assistant_operations row)
  const txManualA = (await one(
    "insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',2000.00,'Manual','2026-12-26T11:00:00-03:00') returning id",
    [accMpArs, catComida],
  )).id;

  // Assistant movement older than 24h (USER_A)
  const txOldA = (await one(
    "insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',3000.00,'Viejo','2026-12-24T12:00:00-03:00') returning id",
    [accMpArs, catComida],
  )).id;

  // User B accounts, categories, and assistant movement
  await login(USER_B);
  const accBArs = (await one("insert into accounts(name,kind,currency_code,opening_balance) values('Cuenta B','wallet','ARS',80000.00) returning id")).id;
  const catBExp = (await one("insert into categories(name,kind) values('Comida B','expense') returning id")).id;
  const txFreshB = (await one(
    "insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',7777.00,'Gasto ajeno','2026-12-26T12:00:00-03:00') returning id",
    [accBArs, catBExp],
  )).id;

  // Record assistant_operations via service_role
  await db.exec("reset role; set role service_role");
  await q(
    "insert into assistant_operations(request_id,user_id,transaction_id,operation,created_at) values($1,$2,$3,'create',$4)",
    [randomUUID(), USER_A, txFreshA, new Date(NOW.getTime() - 2 * 3600 * 1000).toISOString()],
  );
  await q(
    "insert into assistant_operations(request_id,user_id,transaction_id,operation,created_at) values($1,$2,$3,'create',$4)",
    [randomUUID(), USER_A, txOldA, new Date(NOW.getTime() - 25 * 3600 * 1000).toISOString()],
  );
  await q(
    "insert into assistant_operations(request_id,user_id,transaction_id,operation,created_at) values($1,$2,$3,'create',$4)",
    [randomUUID(), USER_B, txFreshB, new Date(NOW.getTime() - 1 * 3600 * 1000).toISOString()],
  );

  async function snapshotTx(txId) {
    await db.exec("reset role");
    return one(
      "select id, user_id, kind, amount::text, currency_code, account_id, category_id, note, occurred_at::text from transactions where id = $1",
      [txId],
    );
  }

  return {
    accMpArs,
    accBankArs,
    accLowArs,
    accUsd,
    catComida,
    catSuper,
    catSueldo,
    txFreshA,
    txManualA,
    txOldA,
    accBArs,
    catBExp,
    txFreshB,
    snapshotTx,
  };
}

test("correctAssistantMovement (PGlite + RLS): caso feliz de categoría y de cuenta conserva los demás campos", async () => {
  const db = await createMigratedTestDb();
  try {
    const w = await seedWorld(db);
    const clientA = makePgliteSupabaseClient(db, USER_A);

    const before = await w.snapshotTx(w.txFreshA);

    // 1. Correct category (Comida -> Supermercado)
    const resCat = await correctAssistantMovement(
      { client: clientA, userId: USER_A, now: NOW },
      { transactionId: w.txFreshA, categoryId: w.catSuper },
    );
    assert.equal(resCat.ok, true);
    if (resCat.ok) {
      assert.equal(resCat.card.type, "movement");
      assert.equal(resCat.card.transactionId, w.txFreshA);
      assert.equal(resCat.card.amount, "5432.10");
      assert.equal(resCat.card.currency, "ARS");
      assert.equal(resCat.card.categoryId, w.catSuper);
      assert.equal(resCat.card.categoryName, "Supermercado");
      assert.equal(resCat.card.accountId, w.accMpArs);
      assert.equal(resCat.card.note, "Almuerzo");
      assert.ok(resCat.reply.length > 0);
    }

    const afterCat = await w.snapshotTx(w.txFreshA);
    assert.equal(afterCat.category_id, w.catSuper);
    assert.equal(afterCat.account_id, before.account_id);
    assert.equal(afterCat.amount, before.amount);
    assert.equal(afterCat.currency_code, before.currency_code);
    assert.equal(afterCat.note, before.note);
    assert.equal(afterCat.occurred_at, before.occurred_at);

    // 2. Correct account (Mercado Pago -> Galicia ARS, same currency, sufficient balance)
    const resAcc = await correctAssistantMovement(
      { client: clientA, userId: USER_A, now: NOW },
      { transactionId: w.txFreshA, accountId: w.accBankArs },
    );
    assert.equal(resAcc.ok, true);
    if (resAcc.ok) {
      assert.equal(resAcc.card.type, "movement");
      assert.equal(resAcc.card.accountId, w.accBankArs);
      assert.equal(resAcc.card.accountName, "Galicia ARS");
      assert.equal(resAcc.card.categoryId, w.catSuper);
      assert.equal(resAcc.card.amount, "5432.10");
      assert.equal(resAcc.card.currency, "ARS");
      assert.ok(resAcc.reply.length > 0);
    }

    const afterAcc = await w.snapshotTx(w.txFreshA);
    assert.equal(afterAcc.account_id, w.accBankArs);
    assert.equal(afterAcc.category_id, w.catSuper);
    assert.equal(afterAcc.amount, before.amount);
    assert.equal(afterAcc.currency_code, before.currency_code);
    assert.equal(afterAcc.note, before.note);
    assert.equal(afterAcc.occurred_at, before.occurred_at);
  } finally {
    await db.close();
  }
});

test("correctAssistantMovement (PGlite + RLS): todos los rechazos dejan la fila intacta", async () => {
  const db = await createMigratedTestDb();
  try {
    const w = await seedWorld(db);
    const clientA = makePgliteSupabaseClient(db, USER_A);

    const cases = [
      {
        name: "movimiento ajeno",
        txId: w.txFreshB,
        input: { transactionId: w.txFreshB, categoryId: w.catSuper },
      },
      {
        name: "movimiento manual (sin assistant_operations)",
        txId: w.txManualA,
        input: { transactionId: w.txManualA, categoryId: w.catSuper },
      },
      {
        name: "movimiento de más de 24 h",
        txId: w.txOldA,
        input: { transactionId: w.txOldA, categoryId: w.catSuper },
      },
      {
        name: "cuenta de otra moneda (ARS -> USD)",
        txId: w.txFreshA,
        input: { transactionId: w.txFreshA, accountId: w.accUsd },
      },
      {
        name: "cuenta ajena (RLS bloquea acceso)",
        txId: w.txFreshA,
        input: { transactionId: w.txFreshA, accountId: w.accBArs },
      },
      {
        name: "categoría ajena (RLS bloquea acceso)",
        txId: w.txFreshA,
        input: { transactionId: w.txFreshA, categoryId: w.catBExp },
      },
      {
        name: "categoría de otro tipo (expense -> income)",
        txId: w.txFreshA,
        input: { transactionId: w.txFreshA, categoryId: w.catSueldo },
      },
      {
        name: "ambos campos (categoryId y accountId)",
        txId: w.txFreshA,
        input: { transactionId: w.txFreshA, categoryId: w.catSuper, accountId: w.accBankArs },
      },
      {
        name: "ningún campo",
        txId: w.txFreshA,
        input: { transactionId: w.txFreshA },
      },
      {
        name: "UUID inválido en transactionId",
        txId: w.txFreshA,
        input: { transactionId: "not-a-uuid", categoryId: w.catSuper },
      },
      {
        name: "UUID inválido en categoryId",
        txId: w.txFreshA,
        input: { transactionId: w.txFreshA, categoryId: "not-a-uuid" },
      },
      {
        name: "UUID inválido en accountId",
        txId: w.txFreshA,
        input: { transactionId: w.txFreshA, accountId: "not-a-uuid" },
      },
      {
        name: "saldo insuficiente en cuenta destino",
        txId: w.txFreshA,
        input: { transactionId: w.txFreshA, accountId: w.accLowArs },
        expectErrorMatch: /saldo/i,
      },
    ];

    for (const c of cases) {
      const before = await w.snapshotTx(c.txId);
      const res = await correctAssistantMovement({ client: clientA, userId: USER_A, now: NOW }, c.input);
      assert.equal(res.ok, false, `debió rechazar: ${c.name}`);
      if (!res.ok) {
        assert.ok(typeof res.error === "string" && res.error.length > 0, `debe devolver mensaje de error: ${c.name}`);
        if (c.expectErrorMatch) {
          assert.match(res.error, c.expectErrorMatch, `mensaje inesperado en ${c.name}: ${res.error}`);
        }
      }
      const after = await w.snapshotTx(c.txId);
      assert.deepEqual(after, before, `la fila en DB no debió cambiar ante rechazo: ${c.name}`);
    }
  } finally {
    await db.close();
  }
});

test("correctAssistantMovement (PGlite + RLS): corregir con el valor que ya tiene devuelve ok:true sin modificar la fila", async () => {
  const db = await createMigratedTestDb();
  try {
    const w = await seedWorld(db);
    const clientA = makePgliteSupabaseClient(db, USER_A);

    const before = await w.snapshotTx(w.txFreshA);

    const sameCat = await correctAssistantMovement(
      { client: clientA, userId: USER_A, now: NOW },
      { transactionId: w.txFreshA, categoryId: w.catComida },
    );
    assert.equal(sameCat.ok, true);
    if (sameCat.ok) {
      assert.equal(sameCat.card.categoryId, w.catComida);
      assert.equal(sameCat.card.accountId, w.accMpArs);
    }
    assert.deepEqual(await w.snapshotTx(w.txFreshA), before);

    const sameAcc = await correctAssistantMovement(
      { client: clientA, userId: USER_A, now: NOW },
      { transactionId: w.txFreshA, accountId: w.accMpArs },
    );
    assert.equal(sameAcc.ok, true);
    if (sameAcc.ok) {
      assert.equal(sameAcc.card.accountId, w.accMpArs);
      assert.equal(sameAcc.card.categoryId, w.catComida);
    }
    assert.deepEqual(await w.snapshotTx(w.txFreshA), before);
  } finally {
    await db.close();
  }
});
