import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { calculateBalances } from "../src/lib/money.ts";

test("borrar cuentas conserva movimientos, moneda y propietario; permite reasignar sin cruzar usuarios", async () => {
  const db = new PGlite();
  const source = "11111111-1111-4111-8111-111111111111";
  const target = "22222222-2222-4222-8222-222222222222";
  const category = "33333333-3333-4333-8333-333333333333";
  const foreign = "44444444-4444-4444-8444-444444444444";
  async function login(user) {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: user, role: "authenticated" })]);
    await db.exec("set role authenticated");
  }
  try {
    await db.exec("create role authenticated nologin; create role anon nologin; create schema auth; create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$; grant usage on schema auth to authenticated; grant execute on function auth.jwt() to authenticated;");
    for (const name of ["20261110142030_finance_core.sql", "20261206202040_unassigned_account_movements.sql"]) {
      await db.exec(await readFile(new URL("../supabase/migrations/" + name, import.meta.url), "utf8"));
    }
    await login("A");
    await db.query("insert into public.accounts(id,name,kind,currency_code) values($1,'Origen','bank','ARS'),($2,'Destino','cash','ARS')", [source, target]);
    await db.query("insert into public.categories(id,name,kind) values($1,'Ingreso','income')", [category]);
    await db.query("insert into public.transactions(kind,account_id,category_id,currency_code,amount) values('income',$1,$2,'ARS',100)", [source, category]);
    await db.query("insert into public.transactions(kind,account_id,transfer_account_id,currency_code,amount) values('transfer',$1,$2,'ARS',10)", [source, target]);
    await login("B");
    await db.query("delete from public.accounts where id=$1", [source]);
    assert.equal((await db.query("select * from public.transactions")).rows.length, 0);
    await db.query("insert into public.accounts(id,name,kind,currency_code) values($1,'Ajena','bank','ARS')", [foreign]);
    await login("A");
    await db.query("delete from public.accounts where id=$1", [source]);
    let rows = (await db.query("select * from public.transactions order by kind")).rows;
    assert.equal(rows.length, 2);
    assert.ok(rows.every(row => row.account_id === null && row.user_id === "A" && row.currency_code === "ARS"));
    assert.equal(rows.find(row => row.kind === "transfer").transfer_account_id, target);
    await assert.rejects(db.query("update public.transactions set account_id=$1 where kind='income'", [foreign]), /foreign key/i);
    await db.query("update public.transactions set account_id=$1 where kind='income'", [target]);
    await db.query("delete from public.accounts where id=$1", [target]);
    rows = (await db.query("select * from public.transactions")).rows;
    assert.ok(rows.every(row => row.account_id === null && row.transfer_account_id === null));
    await db.exec("reset role; set role anon");
    await assert.rejects(db.query("select * from public.transactions"), /permission denied/i);
  } finally { await db.close(); }
});

test("los movimientos sin cuenta conservan su historial y solo afectan al extremo asignado", () => {
  const accounts = [{ id: "B", currency_code: "ARS", opening_balance: "100.00" }];
  const movements = [
    { kind: "expense", account_id: null, currency_code: "ARS", amount: "5.00" },
    { kind: "transfer", account_id: null, transfer_account_id: "B", currency_code: "ARS", amount: "10.00" },
    { kind: "transfer", account_id: "B", transfer_account_id: null, currency_code: "ARS", amount: "2.00" },
  ];
  assert.equal(calculateBalances(accounts, movements).get("B"), 10800n);
});
