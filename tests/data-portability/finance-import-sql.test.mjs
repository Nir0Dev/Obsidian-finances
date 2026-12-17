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
  await db.exec(await readFile(new URL("../../supabase/migrations/20261206202040_baseline.sql", import.meta.url), "utf8"));
  await db.exec(await readFile(new URL("../../supabase/migrations/20261217190955_import_pending_accounts_and_metadata.sql", import.meta.url), "utf8"));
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

test("SQL: soporta movimientos y transferencias con cuenta pendiente (NULL) y metadatos reales en bundle", async () => {
  await login("pending-bundle-user");
  const accBna = { id: "66666666-6666-4666-8666-666666666666", name: "BNA", kind: "bank", currency_code: "ARS", opening_balance: "125000.50" };
  const accArq = { id: "77777777-7777-4777-8777-777777777777", name: "ARQ", kind: "wallet", currency_code: "USD", opening_balance: "340.25" };
  const catFood = { id: "88888888-8888-4888-8888-888888888888", name: "Supermercado", kind: "expense", icon: "groceries", icon_color: "#1baf7a" };

  const rows = [
    // Gasto con cuenta vacía -> account_id = null (para resolver en Alertas)
    { date: "2026-12-10", kind: "expense", account: "", destination: "", category: catFood.id, currency: "ARS", amount: "8900.00", description: "Op. sin cuenta" },
    // Transferencia propia desde cuenta nueva BNA con destino pendiente (null)
    { date: "2026-12-11", kind: "transfer", account: accBna.id, destination: "", category: "", currency: "ARS", amount: "10000.00", description: "TRANSF. NICOLAS LEANDRO ONTIVE" },
    // Transferencia propia hacia cuenta nueva BNA con origen pendiente (null)
    { date: "2026-12-12", kind: "transfer", account: "", destination: accBna.id, category: "", currency: "ARS", amount: "5000.00", description: "TRANSFERENCIA INMEDIATA COE" },
  ];

  const res = await db.query(
    "select public.import_finance_bundle($1,$2,$3,$4,$5) as result",
    [batch(101), JSON.stringify(rows), JSON.stringify([accBna, accArq]), JSON.stringify([catFood]), true],
  );
  assert.equal(res.rows[0].result.count, 3);

  // Verifica que BNA y ARQ guardaron tipo y saldo inicial reales
  const savedAccounts = (await db.query("select name, kind, currency_code, opening_balance::text as opening_balance from public.accounts order by name")).rows;
  assert.deepEqual(savedAccounts, [
    { name: "ARQ", kind: "wallet", currency_code: "USD", opening_balance: "340.25" },
    { name: "BNA", kind: "bank", currency_code: "ARS", opening_balance: "125000.50" },
  ]);

  // Verifica que la categoría guardó ícono y color válidos
  const savedCat = (await db.query("select name, icon, icon_color from public.categories")).rows[0];
  assert.deepEqual(savedCat, { name: "Supermercado", icon: "groceries", icon_color: "#1baf7a" });

  // Verifica las 3 filas en transactions (con NULL en los extremos pendientes)
  const savedTx = (await db.query("select kind, account_id, transfer_account_id, category_id from public.transactions order by occurred_at")).rows;
  assert.equal(savedTx.length, 3);
  assert.equal(savedTx[0].kind, "expense");
  assert.equal(savedTx[0].account_id, null);
  assert.equal(savedTx[0].category_id, catFood.id);
  assert.equal(savedTx[1].kind, "transfer");
  assert.equal(savedTx[1].account_id, accBna.id);
  assert.equal(savedTx[1].transfer_account_id, null);
  assert.equal(savedTx[2].kind, "transfer");
  assert.equal(savedTx[2].account_id, null);
  assert.equal(savedTx[2].transfer_account_id, accBna.id);

  // Duplicado con cuenta NULL también se detecta correctamente
  const dup = await db.query(
    "select public.import_finance_bundle($1,$2,$3,$4,$5) as result",
    [batch(102), JSON.stringify([rows[0]]), "[]", "[]", true],
  );
  assert.equal(dup.rows[0].result.count, 0);

  // Rechaza transferencia con mismo origen y destino cuando ambos están presentes
  await assert.rejects(
    db.query(
      "select public.import_finance_bundle($1,$2,$3,$4,$5)",
      [batch(103), JSON.stringify([{ date: "2026-12-13", kind: "transfer", account: accBna.id, destination: accBna.id, category: "", currency: "ARS", amount: "100.00", description: "Inválida" }]), "[]", "[]", false],
    ),
    /Invalid transfer/,
  );
});
