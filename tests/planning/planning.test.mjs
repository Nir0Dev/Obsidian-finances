import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { convertCents } from "../../src/features/exchange/exchange.ts";
import { dueDate, localDay } from "../../src/features/planning/planning.ts";

test("vencimientos de fin de mes y cambio de mes en Argentina", () => {
  assert.equal(localDay(new Date("2026-03-01T02:59:00Z")), "2026-02-28");
  assert.equal(dueDate("2026-02-01", 31), "2026-02-28");
  assert.equal(dueDate("2028-02-10", 30), "2028-02-29");
  assert.equal(dueDate("2026-12-15", 3), "2026-12-03");
  assert.equal(convertCents(1599n, "USD", "ARS", "1655"), 2646345n);
  assert.equal(convertCents(3000000n, "ARS", "USD", "1500"), 2000n);
  assert.equal(convertCents(1n, "USD", "ARS", "1.5"), 2n);
  assert.equal(convertCents(99n, "USD", "USD", "1500"), 99n);
});

test("las reservas respetan el saldo, la moneda y el propietario de la cuenta", async () => {
  const db = new PGlite();
  const login = sub => db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub })]);
  try {
    await db.exec(`create role anon; create role authenticated; create schema auth;
      create function auth.jwt() returns jsonb language sql stable as $$select current_setting('request.jwt.claims')::jsonb$$;
      grant usage on schema auth to authenticated;`);
    for (const name of ["20261206202040_baseline", "20261215180647_planning", "20261215194006_fixed_expense_frequency"]) {
      await db.exec(await readFile(new URL("../../supabase/migrations/" + name + ".sql", import.meta.url), "utf8"));
    }
    await db.exec("set role authenticated");
    await login("A");
    const { rows: [{ id }] } = await db.query("insert into accounts(name,kind,currency_code,opening_balance) values ('Banco','bank','ARS',100) returning id");
    await db.exec("insert into savings_goals(name,amount,currency_code,saved) values ('Meta anterior',200,'USD',20)");
    await db.exec("reset role");
    await db.exec(await readFile(new URL("../../supabase/migrations/20261215205850_goal_appearance_and_reservations.sql", import.meta.url), "utf8"));
    await db.exec("set role authenticated");
    const { rows: [legacy] } = await db.query("select saved::text, icon, account_id from savings_goals");
    assert.deepEqual(legacy, { saved: "20.00", icon: "piggy-bank", account_id: null });
    const create = (name, currency, saved) => db.query(
      "insert into savings_goals(name,amount,currency_code,saved,account_id) values ($1,200,$2,$3,$4)",
      [name, currency, saved, id],
    );
    await create("Viaje", "ARS", 60);
    await assert.rejects(create("PC", "ARS", 41), /Insufficient balance/);
    await assert.rejects(create("Otra moneda", "USD", 1), /Invalid savings goal account/);
    await create("PC", "ARS", 40);
    await assert.rejects(db.exec("update savings_goals set saved=61 where name='Viaje'"), /Insufficient balance/);
    await login("B");
    await assert.rejects(create("Cuenta ajena", "ARS", 1), /Invalid savings goal account/);
    assert.equal((await db.query("select id from savings_goals")).rows.length, 0);
    await login("A");
    await db.exec("delete from savings_goals where name='PC'");
    await db.exec("update savings_goals set saved=100 where name='Viaje'");
    assert.equal((await db.query("select id from transactions")).rows.length, 0);
    await db.query("delete from accounts where id=$1", [id]);
    const { rows: [detached] } = await db.query("select saved::text, account_id from savings_goals where name='Viaje'");
    assert.deepEqual(detached, { saved: "100.00", account_id: null });
  } finally {
    await db.close();
  }
});

test("planes privados, pagos únicos, aportes y reinicio", async () => {
  const db = new PGlite();
  const login = async sub => db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({sub})]);
  const count = async table => (await db.query("select count(*)::int as n from public." + table)).rows[0].n;
  try {
    await db.exec(`create role anon; create role authenticated; create schema auth;
      create function auth.jwt() returns jsonb language sql stable as $$select current_setting('request.jwt.claims')::jsonb$$;
      grant usage on schema auth to authenticated;`);
    for (const name of ["20261206202040_baseline", "20261215180647_planning"]) {
      await db.exec(await readFile(new URL("../../supabase/migrations/" + name + ".sql", import.meta.url), "utf8"));
    }
    await db.exec("set role authenticated");
    await login("A");
    await db.exec(`insert into accounts(name,kind,currency_code) values ('Banco','bank','ARS');
      insert into categories(name,kind) values ('Casa','expense');
      insert into fixed_expenses(name,amount,currency_code,due_day,start_month,account_id,category_id)
      select 'Alquiler',500,'USD',31,'2025-01-01',accounts.id,categories.id from accounts,categories;
      insert into savings_goals(name,amount,currency_code) values ('Viaje',200,'USD');
      update savings_goals set saved=150;`);
    assert.equal(await count("transactions"), 0);
    await assert.rejects(db.exec("update savings_goals set saved=201"), /check constraint/);
    await db.exec("select sync_fixed_expense_periods()");
    const pay = "select pay_fixed_expense(id,$1,(now() at time zone 'America/Argentina/Buenos_Aires')::date,750000,account_id,'ARS',1500,'oficial',now()) from fixed_expenses";
    await assert.rejects(db.query(pay, ["2025-02-01"]), /período pendiente cambió/);
    await db.query(pay, ["2025-01-01"]);
    await assert.rejects(db.query(pay, ["2025-01-01"]), /período pendiente cambió/);
    await db.query(pay, ["2025-02-01"]);
    assert.equal(await count("transactions"), 2);
    await db.exec("select edit_fixed_expense(id,'Alquiler',900,'USD',15::smallint,account_id,category_id) from fixed_expenses");
    const { rows: [period] } = await db.query("select amount::text, due_date::text from fixed_expense_periods where month='2025-02-01'");
    assert.deepEqual(period, { amount: "500.00", due_date: "2025-02-28" });
    const { rows: [payment] } = await db.query("select currency_code, fixed_payment_details from transactions limit 1");
    assert.equal(payment.currency_code, "ARS");
    assert.equal(payment.fixed_payment_details.rate, 1500);
    await db.exec("insert into user_preferences(dollar_type) values ('bolsa')");
    await db.exec("delete from transactions where fixed_month='2025-01-01'");
    await db.query(pay, ["2025-01-01"]);
    await login("B");
    assert.equal(await count("savings_goals"), 0);
    assert.equal(await count("fixed_expenses"), 0);
    assert.equal(await count("fixed_expense_periods"), 0);
    assert.equal(await count("user_preferences"), 0);
    await assert.rejects(db.exec("insert into savings_goals(user_id,name,amount,currency_code) values ('A','Otro',1,'USD')"), /row-level security/);
    await db.exec("delete from fixed_expenses; delete from savings_goals");
    await login("A");
    assert.equal(await count("fixed_expenses"), 1);
    await db.exec("reset role");
    await db.exec(await readFile(new URL("../../supabase/migrations/20261215194006_fixed_expense_frequency.sql", import.meta.url), "utf8"));
    await db.exec("set role authenticated");
    assert.equal(await count("transactions"), 2);
    await db.exec("select edit_fixed_expense_schedule(id,name,amount,currency_code,due_day,account_id,category_id,'weekly',1::smallint,null) from fixed_expenses");
    await db.exec("select sync_fixed_expense_periods()");
    assert.equal((await db.query("select count(*)::int n from fixed_expense_periods where month='2025-02-01'")).rows[0].n, 1);
    await db.exec("delete from fixed_expenses");
    assert.equal(await count("transactions"), 2);
    await db.exec(`insert into fixed_expenses(name,amount,currency_code,due_day,start_month,account_id,category_id,frequency,due_weekday)
      select 'Semanal',100,'ARS',1,'2025-02-01',accounts.id,categories.id,'weekly',1 from accounts,categories;
      insert into fixed_expenses(name,amount,currency_code,due_day,start_month,frequency,due_month)
      values ('Anual',100,'ARS',29,'2025-01-01','yearly',2);
      select sync_fixed_expense_periods();`);
    const { rows: weekly } = await db.query("select p.month::text from fixed_expense_periods p join fixed_expenses f on f.id=p.expense_id where f.name='Semanal' and p.month between '2025-02-01' and '2025-02-28' order by p.month");
    assert.deepEqual(weekly.map(row => row.month), ["2025-02-03", "2025-02-10", "2025-02-17", "2025-02-24"]);
    const { rows: yearly } = await db.query("select p.due_date::text from fixed_expense_periods p join fixed_expenses f on f.id=p.expense_id where f.name='Anual' and p.month between '2025-01-01' and '2025-12-31'");
    assert.deepEqual(yearly, [{ due_date: "2025-02-28" }]);
    const payWeekly = "select pay_fixed_expense(id,$1,(now() at time zone 'America/Argentina/Buenos_Aires')::date,100,account_id,'ARS',null,null,null) from fixed_expenses where name='Semanal'";
    await assert.rejects(db.query(payWeekly, ["2025-02-10"]), /período pendiente cambió/);
    await db.query(payWeekly, ["2025-02-03"]);
    await db.query(payWeekly, ["2025-02-10"]);
    await db.exec("insert into fixed_expenses(name,amount,currency_code,due_day,start_month) values ('Internet',30,'ARS',2,'2025-01-01')");
    await db.exec("select reset_own_finance_data('movements','BORRAR MOVIMIENTOS')");
    assert.equal(await count("transactions"), 0);
    assert.equal(await count("savings_goals"), 1);
    await db.exec("select reset_own_finance_data('reset','EMPEZAR DE CERO')");
    assert.equal(await count("savings_goals"), 0);
    assert.equal(await count("fixed_expenses"), 0);
  } finally {
    await db.close();
  }
});
