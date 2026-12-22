import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("alert inbox migrations: no push config, owner isolation, dedup and payment independence", async () => {
  const db = new PGlite();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  try {
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create function auth.jwt() returns jsonb language sql stable as $$select current_setting('request.jwt.claims',true)::jsonb$$; grant usage on schema auth to authenticated;");
    const dir = new URL("../../supabase/migrations/", import.meta.url);
    for (const name of (await readdir(dir)).filter(n => n.endsWith(".sql")).sort()) {
      await db.exec(await readFile(new URL(name, dir), "utf8"));
    }
    await db.exec("set role service_role");
    assert.equal((await q("select seed_categories_for('new-user') as n"))[0].n, 18);
    assert.equal((await q("select seed_categories_for('new-user') as n"))[0].n, 0);
    await q("select sync_fixed_expense_periods_daily()");
    await db.exec("reset role");
    const [{id:currentExpense}] = await q("insert into fixed_expenses(user_id,name,amount,currency_code,due_day,start_month) values('new-user','Alquiler',20,'ARS',1,date_trunc('month', now() at time zone 'America/Argentina/Buenos_Aires')::date) returning id");
    const periods = () => q("select month from fixed_expense_periods where expense_id=$1", [currentExpense]);
    assert.equal((await periods()).length, 2);
    await db.exec("set role service_role");
    await q("select sync_fixed_expense_periods_daily()");
    await db.exec("reset role");
    assert.equal((await periods()).length, 2);
    await q("update fixed_expenses set due_day = 15, schedule_from = (date_trunc('month', now() at time zone 'America/Argentina/Buenos_Aires') + interval '1 month')::date where id=$1", [currentExpense]);
    const dates = await q("select extract(day from due_date)::int as day from fixed_expense_periods where expense_id=$1 order by month", [currentExpense]);
    assert.deepEqual(dates, [{ day: 1 }, { day: 15 }]);
    await q("delete from fixed_expenses where id=$1", [currentExpense]);
    const [{id:account}] = await q("insert into accounts(user_id,name,kind,currency_code) values('alice','Banco','bank','ARS') returning id");
    const [{id:cat}] = await q("insert into categories(user_id,name,kind) values('alice','Casa','expense') returning id");
    const [{id:expense}] = await q("insert into fixed_expenses(user_id,name,amount,currency_code,due_day,start_month,account_id,category_id) values('alice','Internet',20,'ARS',1,'2028-02-01',$1,$2) returning id",[account,cat]);
    await db.exec("set role service_role");
    await q("select alert_inbox_generate(null,'2028-02-29')");
    await q("select alert_inbox_generate(null,'2028-02-29')");
    assert.equal((await q("select * from web_push_subscriptions")).length, 0);
    const [notice] = await q("select id,due_date::text from alert_inbox");
    assert.equal(notice.due_date, "2028-03-01");
    assert.equal((await q("select id from alert_inbox")).length, 1);
    await db.exec("reset role; set role authenticated; set request.jwt.claims = '{\"sub\":\"bob\"}'");
    assert.equal((await q("select id from alert_inbox")).length, 0);
    assert.equal((await q("select alert_inbox_mark_read($1) as ok",[notice.id]))[0].ok,false);
    await assert.rejects(q("select alert_inbox_generate('alice','2028-04-01')"),/permission denied/);
    await db.exec("set request.jwt.claims = '{\"sub\":\"alice\"}'");
    assert.equal((await q("select id from alert_inbox")).length, 1);
    assert.equal((await q("select alert_inbox_mark_read($1) as ok",[notice.id]))[0].ok,true);
    assert.equal((await q("select alert_inbox_mark_read($1) as ok",[notice.id]))[0].ok,true);
    await assert.rejects(q("update alert_inbox set title='spoof'"),/permission denied/);
    await db.exec("reset role");
    assert.equal((await q("select web_push_due('alice','2028-03-01') as due"))[0].due,true);
    await q("insert into fixed_expense_periods(user_id,expense_id,month,due_date,amount,currency_code) values('alice',$1,'2028-03-01','2028-03-02',20,'ARS')",[expense]);
    await q("select alert_inbox_generate(null,'2028-03-01')");
    const moved = await q("select id,due_date::text from alert_inbox where resolved_at is null");
    assert.deepEqual(moved,[{id:notice.id,due_date:"2028-03-02"}]);
    await q("insert into transactions(user_id,kind,amount,currency_code,account_id,category_id,occurred_at,fixed_expense_id,fixed_month) values('alice','expense',20,'ARS',$1,$2,'2028-03-01',$3,'2028-03-01')",[account,cat,expense]);
    await q("select alert_inbox_generate(null,'2028-03-01')");
    assert.equal((await q("select id from alert_inbox where resolved_at is null")).length,0);
    await q("select alert_inbox_generate(null,'2028-04-01')");
    assert.deepEqual((await q("select due_date::text from alert_inbox where resolved_at is null")),[{due_date:"2028-04-01"}]);
    assert.equal((await q("select 1 from alert_inbox where due_date < '2028-03-01'")).length,0);
  } finally { await db.close(); }
});
