import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

let db;
const A="11111111-1111-4111-8111-111111111111",B="22222222-2222-4222-8222-222222222222",C="33333333-3333-4333-8333-333333333333";
const movement={kind:"expense",account_id:A,transfer_account_id:null,category_id:C,currency_code:"ARS",amount:"1500.01",occurred_at:"2026-12-01T12:00:00-03:00",note:"SQL sintético"};
const batch=n=>`aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12,"0")}`;
const run=(id,rows,duplicates=false)=>db.query("select public.import_finance_movements($1::uuid,$2::jsonb,$3::boolean) as result",[id,JSON.stringify(rows),duplicates]);
async function login(user) {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user,role:"authenticated"})]);
  await db.exec("set role authenticated");
}
before(async()=>{
  db=new PGlite();
  await db.exec("create role anon nologin; create role authenticated nologin; create schema auth; create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$; grant usage on schema auth to authenticated, anon; grant execute on function auth.jwt() to authenticated, anon;");
  for(const name of ["20261110142030_finance_core.sql","20261204090000_finance_import.sql"]) await db.exec(await readFile(new URL(`../supabase/migrations/${name}`,import.meta.url),"utf8"));
  await db.exec(await readFile(new URL("../supabase/migrations/20261125120000_accounts_other.sql", import.meta.url), "utf8"));
  await db.exec(await readFile(new URL("../supabase/migrations/20261206014918_finance_import_bundle.sql", import.meta.url), "utf8"));
  for (const name of ["20261124160000_default_categories.sql", "20261125130000_settings_appearance.sql", "20261206015921_finance_data_reset.sql"]) {
    await db.exec(await readFile(new URL("../supabase/migrations/" + name, import.meta.url), "utf8"));
  }
  await login("import-user-a");
  await db.query("insert into public.accounts(id,name,kind,currency_code) values ($1,'Banco prueba','bank','ARS'),($2,'Efectivo','cash','ARS')",[A,B]);
  await db.query("insert into public.categories(id,name,kind) values ($1,'Alimentos','expense')",[C]);
});
after(async()=>{await db?.close();});

test("SQL PostgreSQL embebido: lote atómico, reintento y conflicto de contenido con rol authenticated",async()=>{
  const transfer={...movement,kind:"transfer",category_id:null,transfer_account_id:B};
  const first=await run(batch(1),[movement,transfer]);
  assert.deepEqual(first.rows[0].result,{count:2,already_saved:false});
  const retry=await run(batch(1),[movement,transfer]);
  assert.deepEqual(retry.rows[0].result,{count:2,already_saved:true});
  assert.equal((await db.query("select count(*)::int as n from public.transactions")).rows[0].n,2);
  await assert.rejects(run(batch(1),[{...movement,amount:"2.00"}]),/Batch content changed/);
});

test("SQL: una fila inválida revierte también las anteriores y el recibo",async()=>{
  const before=(await db.query("select count(*)::int as n from public.transactions")).rows[0].n;
  await assert.rejects(run(batch(2),[{...movement,note:"primera válida"},{...movement,transfer_account_id:B}]),/Invalid category/);
  assert.equal((await db.query("select count(*)::int as n from public.transactions")).rows[0].n,before);
  assert.equal((await db.query("select count(*)::int as n from public.finance_import_batches where id=$1",[batch(2)])).rows[0].n,0);
});

test("SQL: detecta duplicados existentes y dentro del lote, exige aceptación explícita",async()=>{
  await assert.rejects(run(batch(3),[movement]),/duplicate/);
  await assert.rejects(run(batch(4),[{...movement,note:"repetido"},{...movement,note:"repetido"}]),/duplicate/);
  assert.equal((await db.query("select count(*)::int as n from public.transactions where note='repetido'")).rows[0].n,0);
  assert.equal((await run(batch(3),[movement],true)).rows[0].result.count,1);
});

test("SQL: RLS aísla usuarios, referencias ajenas y recibos; no usa rol propietario en las aserciones",async()=>{
  await login("import-user-b");
  assert.equal((await db.query("select current_user as role")).rows[0].role,"authenticated");
  assert.equal((await db.query("select count(*)::int as n from public.finance_import_batches")).rows[0].n,0);
  assert.equal((await db.query("select count(*)::int as n from public.transactions")).rows[0].n,0);
  await assert.rejects(run(batch(1),[movement]),/Source account unavailable/);
  await login("import-user-a");
});

test("SQL: rechaza moneda cruzada, importe inválido y acceso anon",async()=>{
  await assert.rejects(run(batch(5),[{...movement,currency_code:"USD"}]),/Source account unavailable/);
  await assert.rejects(run(batch(5),[{...movement,amount:"1.001"}]),/Invalid movement/);
  await db.exec("reset role; set role anon");
  await assert.rejects(run(batch(5),[movement]),/permission denied/);
  await login("import-user-a");
});

test("bundle crea referencias, omite duplicados, permite incluirlos y revierte fallos", async () => {
  await login("bundle-user");
  const account = {id:A,name:"Nueva",kind:"other",currency_code:"ARS"};
  const category = {id:C,name:"Nueva categoría",kind:"expense"};
  const row = {date:"2026-12-01",kind:"expense",account:A,destination:"",category:C,currency:"ARS",amount:"12.00",description:"Bundle"};
  const call = (id, rows, accounts, categories, skip=true) => db.query("select public.import_finance_bundle($1,$2,$3,$4,$5) as result",[id,JSON.stringify(rows),JSON.stringify(accounts),JSON.stringify(categories),skip]);
  // UUIDs owned by another user cannot be reused.
  await assert.rejects(call(batch(80),[row],[account],[category]));
  const freshAccount={...account,id:"44444444-4444-4444-8444-444444444444"};
  const freshCategory={...category,id:"55555555-5555-4555-8555-555555555555"};
  const fresh={...row,account:freshAccount.id,category:freshCategory.id};
  await assert.rejects(call(batch(81),[{...fresh,amount:"-1"}],[freshAccount],[freshCategory]));
  assert.equal((await db.query("select count(*)::int n from public.accounts")).rows[0].n,0);
  const first=await call(batch(82),[fresh,fresh],[freshAccount],[freshCategory]);
  assert.equal(first.rows[0].result.count,1);
  assert.equal((await call(batch(82),[fresh,fresh],[freshAccount],[freshCategory])).rows[0].result.already_saved,true);
  assert.equal((await call(batch(83),[fresh],[],[])).rows[0].result.count,0);
  assert.equal((await call(batch(84),[fresh],[],[],false)).rows[0].result.count,1);
});

test("borrado exige confirmación, conserva saldos iniciales y aísla usuarios", async () => {
  await login("reset-user");
  await db.query("insert into public.accounts(id,name,kind,currency_code,opening_balance) values($1,'Reset','bank','ARS',100)",[batch(90)]);
  await db.query("insert into public.categories(id,name,kind) values($1,'Reset','expense')",[batch(91)]);
  await db.query("insert into public.transactions(kind,account_id,category_id,currency_code,amount,occurred_at) values('expense',$1,$2,'ARS',10,now())",[batch(90),batch(91)]);
  await assert.rejects(db.query("select public.reset_own_finance_data('movements','incorrecto')"));
  assert.equal((await db.query("select count(*)::int n from public.transactions")).rows[0].n,1);
  await db.query("select public.reset_own_finance_data('movements','BORRAR MOVIMIENTOS')");
  assert.equal((await db.query("select count(*)::int n from public.transactions")).rows[0].n,0);
  assert.equal(String((await db.query("select opening_balance from public.accounts")).rows[0].opening_balance),"100.00");
  await db.query("select public.reset_own_finance_data('reset','EMPEZAR DE CERO')");
  assert.equal((await db.query("select count(*)::int n from public.accounts")).rows[0].n,0);
  assert.equal((await db.query("select count(*)::int n from public.categories")).rows[0].n,0);
  await db.query("select public.reset_own_finance_data('delete_account','ELIMINAR MI CUENTA')");
  await login("import-user-a");
  assert.equal((await db.query("select count(*)::int n from public.accounts")).rows[0].n,2);
  await db.exec("reset role; set role anon");
  await assert.rejects(db.query("select public.reset_own_finance_data('reset','EMPEZAR DE CERO')"));
});
