import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { calculateBalances, decimalToCents } from "../../src/lib/money.ts";
import { dashboardMonth } from "../../src/features/overview/dashboard-month.ts";
import { summarizeDashboard, summarizeExpensesByCategory } from "../../src/features/overview/dashboard.ts";
import { createMigratedTestDb } from "../helpers/pglite-db.mjs";

function makeUnitVector(axis) {
  const arr = new Array(1024).fill(0);
  arr[axis] = 1;
  return `[${arr.join(",")}]`;
}

test("SQL asistente: migración, RLS, aislamiento entre dos usuarios, cupo atómico, vencimiento 24h y reversión sin borrar movimientos", async () => {
  const db = await createMigratedTestDb();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const one = async (sql, params = []) => (await q(sql, params))[0];
  const login = async (sub) => {
    await db.exec("reset role; set role authenticated");
    await q("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub, role: "authenticated" })]);
  };

  try {
    // Seed user A and user B accounts, categories, transactions
    await login("user_a");
    const accA = (await one("insert into accounts(name,kind,currency_code,opening_balance) values('Mercado Pago','wallet','ARS',10000) returning id")).id;
    const catA = (await one("insert into categories(name,kind) values('Comida','expense') returning id")).id;
    const txA = (await one("insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',2500,'Café con amigos','2026-12-20T15:00:00-03:00') returning id", [accA, catA])).id;
    await q(
      "insert into assistant_embeddings(source_type,source_id,transaction_id,model,content_hash,content_text,embedding) values('transaction',$1,$1,'baai/bge-m3','h1','Café con amigos · Comida',$2::vector)",
      [txA, makeUnitVector(0)],
    );

    // Authenticated user CANNOT insert or delete assistant_messages (server-only writes)
    await assert.rejects(q("insert into assistant_messages(role,content) values('user','Forjado A')"), /permission denied/);
    await assert.rejects(q("delete from assistant_messages where user_id='user_a'"), /permission denied/);

    // Only service_role can insert messages
    await db.exec("reset role; set role service_role");
    await q("insert into assistant_messages(user_id,role,content) values('user_a','user','Hola A')");
    await q("insert into assistant_messages(user_id,role,content,expires_at) values('user_a','user','Viejo A', now() - interval '1 hour')");

    // Expired message is hidden by RLS immediately, while valid own message IS readable
    await login("user_a");
    const msgsA = await q("select content from assistant_messages");
    assert.deepEqual(msgsA.map((m) => m.content), ["Hola A"]);
    await assert.rejects(q("delete from assistant_messages"), /permission denied/);

    // User A cannot self-enable participant or modify usage/operations
    await assert.rejects(q("insert into assistant_participants(user_id) values('user_a')"), /permission denied/);
    await assert.rejects(q("insert into assistant_usage(user_id,month,cost_usd) values('user_a','2026-12',0)"), /permission denied/);
    await assert.rejects(q("select public.assistant_reserve_budget('user_a','2026-12',0.01,1.0)"), /permission denied/);

    // User B cannot see A's messages, embeddings, or search A's vectors
    await login("user_b");
    assert.equal((await q("select * from assistant_messages")).length, 0);
    assert.equal((await q("select * from assistant_embeddings")).length, 0);
    const searchB = await q("select * from public.assistant_search('café', $1::vector, 'transaction', null, null, null, null, 0.1, 10)", [makeUnitVector(0)]);
    assert.equal(searchB.length, 0);

    // User A finds own vector via assistant_search
    await login("user_a");
    const searchA = await q("select source_id, similarity, lexical_match from public.assistant_search('salidas', $1::vector, 'transaction', null, null, null, null, 0.5, 10)", [makeUnitVector(0)]);
    assert.equal(searchA.length, 1);
    assert.equal(searchA[0].source_id, txA);
    assert.ok(searchA[0].similarity > 0.99);

    // Service role atomic budget reservation prevents overspending under simultaneous reservations
    await db.exec("reset role; set role service_role");
    assert.equal((await one("select public.assistant_reserve_budget('user_a','2026-12',0.60,1.00) as ok")).ok, true);
    assert.equal((await one("select public.assistant_reserve_budget('user_a','2026-12',0.50,1.00) as ok")).ok, false);
    await q("select public.assistant_settle_budget('user_a','2026-12',0.60,0.05,100,50,150)");
    const usage = await one("select cost_usd::text, reserved_usd::text, total_tokens, requests_count from assistant_usage where user_id='user_a' and month='2026-12'");
    assert.equal(usage.cost_usd, "0.050000");
    assert.equal(usage.reserved_usd, "0.000000");
    assert.equal(Number(usage.total_tokens), 150);
    assert.equal(Number(usage.requests_count), 1);

    // Cleanup expired messages deletes only expired
    const deleted = (await one("select public.assistant_cleanup_expired_messages() as n")).n;
    assert.equal(Number(deleted), 1);

    // Item 4: >50 messages ordering returns the 50 MOST RECENT in stable chronological order (seq tie-breaker)
    const sameTs = new Date(Date.now() + 60_000).toISOString();
    for (let i = 1; i <= 55; i++) {
      await q("insert into assistant_messages(user_id,role,content,created_at) values('user_a',$1,$2,$3)", [
        i % 2 === 1 ? "user" : "assistant",
        `msg-${i}`,
        sameTs,
      ]);
    }
    await login("user_a");
    const latest50 = (await q("select content, seq from assistant_messages order by created_at desc, seq desc limit 50")).reverse();
    assert.equal(latest50.length, 50);
    assert.equal(latest50[0].content, "msg-6");
    assert.equal(latest50[49].content, "msg-55");

    // Item 6: Idempotent request claim prevents duplicate execution
    await db.exec("reset role; set role service_role");
    const reqId = randomUUID();
    const c1 = await one("select * from public.assistant_claim_request('user_a', $1)", [reqId]);
    assert.equal(c1.claimed, true);
    const c2 = await one("select * from public.assistant_claim_request('user_a', $1)", [reqId]);
    assert.equal(c2.claimed, false);

    // Item 7: Per-user cleanup removes expired messages even when hidden by RLS
    await q("insert into assistant_messages(user_id,role,content,expires_at) values('user_a','user','expirado', now() - interval '2 hours')");
    const userCleaned = (await one("select public.assistant_cleanup_user_expired_messages('user_a') as n")).n;
    assert.equal(Number(userCleaned), 1);

    // Item 14: Stale budget reservations are automatically released
    const staleResId = randomUUID();
    assert.equal((await one("select public.assistant_reserve_budget('user_a','2026-11',0.90,1.00,$1,300) as ok", [staleResId])).ok, true);
    assert.equal((await one("select public.assistant_reserve_budget('user_a','2026-11',0.50,1.00,gen_random_uuid(),300) as ok")).ok, false);
    await q("update assistant_budget_reservations set created_at = now() - interval '10 minutes' where reservation_id = $1", [staleResId]);
    assert.equal((await one("select public.assistant_reserve_budget('user_a','2026-11',0.50,1.00,gen_random_uuid(),300) as ok")).ok, true, "reserva vencida debe liberarse automáticamente");

    // Rollback script removes assistant tables/functions WITHOUT deleting user transactions!
    await db.exec("reset role");
    const rollbackSql = await readFile(new URL("../../supabase/rollback/20261226000000_assistant_rollback.sql", import.meta.url), "utf8");
    await db.exec(rollbackSql);

    const remainingTx = await q("select id from transactions where id=$1", [txA]);
    assert.equal(remainingTx.length, 1, "la reversión no debe borrar movimientos del usuario");
    await assert.rejects(q("select * from assistant_messages"), /does not exist/);
  } finally {
    await db.close();
  }
});

test("cálculos: assistant_balances coincide con calculateBalances y assistant_aggregate con los totales de Inicio", async () => {
  const db = await createMigratedTestDb();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const one = async (sql, params = []) => (await q(sql, params))[0];

  try {
    await db.exec("set role authenticated");
    await q("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: "user_calc", role: "authenticated" })]);

    const accBank = (await one("insert into accounts(name,kind,currency_code,opening_balance) values('Galicia','bank','ARS',50000.00) returning id")).id;
    const accWallet = (await one("insert into accounts(name,kind,currency_code,opening_balance) values('Mercado Pago','wallet','ARS',10000.25) returning id")).id;
    const accUsd = (await one("insert into accounts(name,kind,currency_code,opening_balance) values('Caja USD','bank','USD',300.50) returning id")).id;
    const accCard = (await one("insert into accounts(name,kind,currency_code,opening_balance) values('Visa','credit','ARS',0.00) returning id")).id;

    const catComida = (await one("insert into categories(name,kind) values('Comida','expense') returning id")).id;
    const catSuper = (await one("insert into categories(name,kind) values('Supermercado','expense') returning id")).id;
    const catSueldo = (await one("insert into categories(name,kind) values('Sueldo','income') returning id")).id;

    // Movements: normal ARS, USD, credit card, unassigned (account_id IS NULL), month boundary around Argentina midnight, and a transfer
    await q("insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('income',$1,$2,'ARS',120000.00,'Sueldo dic','2026-12-01T00:30:00-03:00')", [accBank, catSueldo]);
    await q("insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',4500.50,'Almuerzo','2026-12-05T13:00:00-03:00')", [accWallet, catComida]);
    await q("insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',18200.00,'Compra mensual','2026-12-10T18:00:00-03:00')", [accCard, catSuper]);
    await q("insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',null,$1,'ARS',1500.00,'Gasto sin cuenta','2026-12-12T10:00:00-03:00')", [catComida]);
    await q("insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'USD',45.75,'Software','2026-12-15T11:00:00-03:00')", [accUsd, catComida]);
    // Movement in November (23:30 ART on Nov 30 = 02:30 UTC Dec 1!) must stay in November
    await q("insert into transactions(kind,account_id,category_id,currency_code,amount,note,occurred_at) values('expense',$1,$2,'ARS',9999.00,'Cena fin de mes','2026-11-30T23:30:00-03:00')", [accWallet, catComida]);
    // Paired transfer via move_account_balance
    await q("select public.move_account_balance($1,$2,$3,15000.00,null,'2026-12-08T12:00:00-03:00','Ahorro MP')", [randomUUID(), accBank, accWallet]);

    // 1. Compare assistant_balances() with calculateBalances()
    const accounts = await q("select id,name,kind,currency_code,opening_balance::text,created_at::text from accounts");
    const movements = await q("select account_id,transfer_account_id,currency_code,kind,amount::text from transactions");
    const expectedBalances = calculateBalances(accounts, movements);
    const sqlBalances = await q("select * from public.assistant_balances()");

    assert.equal(sqlBalances.length, expectedBalances.size);
    for (const row of sqlBalances) {
      assert.equal(decimalToCents(row.balance), expectedBalances.get(row.account_id), `saldo distinto para ${row.name}`);
    }

    // 2. Compare assistant_aggregate() with Inicio (summarizeDashboard & summarizeExpensesByCategory) for 2026-12
    const dec = dashboardMonth("2026-12");
    const categories = await q("select id,name,kind,created_at::text from categories");
    const monthlyMovements = await q(
      "select kind,amount::text,currency_code,category_id from transactions where kind in ('income','expense') and occurred_at >= $1 and occurred_at < $2",
      [dec.from, dec.to],
    );
    const dashboardSummaries = summarizeDashboard(accounts, expectedBalances, monthlyMovements);
    const dashboardCatExpenses = summarizeExpensesByCategory(categories, monthlyMovements, "expense");

    const sqlExpTotals = await q("select * from public.assistant_aggregate('suma','expense',$1,$2)", [dec.from, dec.to]);
    const sqlIncTotals = await q("select * from public.assistant_aggregate('suma','income',$1,$2)", [dec.from, dec.to]);

    for (const summary of dashboardSummaries) {
      const expRow = sqlExpTotals.find((r) => r.currency_code === summary.currency);
      const incRow = sqlIncTotals.find((r) => r.currency_code === summary.currency);
      assert.equal(expRow ? decimalToCents(expRow.value) : 0n, summary.expense, `gastos ${summary.currency}`);
      assert.equal(incRow ? decimalToCents(incRow.value) : 0n, summary.income, `ingresos ${summary.currency}`);
    }

    const sqlByCat = await q("select * from public.assistant_aggregate('suma','expense',$1,$2,null,null,null,null,null,'categoria')", [dec.from, dec.to]);
    assert.equal(sqlByCat.length, dashboardCatExpenses.length);
    for (const catExp of dashboardCatExpenses) {
      const row = sqlByCat.find((r) => r.currency_code === catExp.currency && r.group_key === catExp.id);
      assert.ok(row, `falta categoría ${catExp.name} (${catExp.currency})`);
      assert.equal(decimalToCents(row.value), catExp.amount);
    }

    // Check November boundary: 2026-11-30T23:30-03:00 is grouped into 2026-11, NOT 2026-12
    const byMonth = await q("select * from public.assistant_aggregate('suma','expense',null,null,null,null,'ARS',null,null,'mes')");
    const novRow = byMonth.find((r) => r.group_key === "2026-11");
    assert.ok(novRow);
    assert.equal(novRow.value, "9999.00");
  } finally {
    await db.close();
  }
});
