import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { parsePushSubscription, trustedPushEndpoint } from "../../src/features/push/subscription.ts";

const endpoint = "https://fcm.googleapis.com/fcm/send/device-test";
const key = "B"+"A".repeat(86), token = "A".repeat(22);

test("push provider URL and JSON validation reject private endpoints, spoofing, path tricks, and expiry", () => {
  assert.ok(parsePushSubscription({ endpoint, keys:{ p256dh:key,auth:token } }));
  assert.ok(trustedPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abc"));
  assert.ok(trustedPushEndpoint("https://web.push.apple.com/abcdefgh"));
  for (const x of [
    "http://fcm.googleapis.com/fcm/send/abc", "https://fcm.googleapis.com.evil.test/fcm/send/abc",
    "https://fcm.googleapis.com@127.0.0.1/fcm/send/abc", "https://fcm.googleapis.com:443/fcm/send/abc",
    "https://fcm.googleapis.com/fcm/send/../abc", "https://fcm.googleapis.com/fcm/send/abc?redirect=1",
    "https://fcm.googleapis.com/fcm/send/abc#secret", "https://169.254.169.254/fcm/send/abc",
  ]) assert.equal(trustedPushEndpoint(x),false,x);
  assert.equal(parsePushSubscription({endpoint,keys:{p256dh:key,auth:token},expirationTime:100},101),null);
  assert.equal(parsePushSubscription({endpoint,keys:{p256dh:key,auth:{}}}),null);
});

test("push SQL: ownership, rate limiting, unsynced rollovers, pending payments, and outbox dedup", async () => {
  const db = new PGlite();
  const q = async (sql, params=[]) => (await db.query(sql,params)).rows;
  const value = async (sql,params=[]) => (await q(sql,params))[0]?.v;
  try {
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create function auth.jwt() returns jsonb language sql stable as $$select current_setting('request.jwt.claims',true)::jsonb$$; grant usage on schema auth to authenticated;");
    const dir = new URL("../../supabase/migrations/", import.meta.url);
    for (const name of (await readdir(dir)).filter(n=>n.endsWith(".sql")).sort()) await db.exec(await readFile(new URL(name,dir),"utf8"));
    await db.exec("set role authenticated");
    await assert.rejects(q("select * from web_push_subscriptions"),/permission denied/);
    await assert.rejects(q("select web_push_claim()"),/permission denied/);
    await db.exec("reset role; set role service_role");
    const bind = (owner,session,k=key) => value("select web_push_bind($1,$2,$3,$4,$5,now()+interval '1 day') v",[owner,session,endpoint,k,token]);
    const sid = await bind("owner-a","sess-1");
    assert.ok(sid);
    assert.equal(await bind("owner-b","sess-b"),null);
    assert.equal(await bind("owner-a","sess-2","B"+"B".repeat(86)),null);
    assert.equal(await bind("owner-a","sess-2"),sid);
    assert.equal(await value("select session_id v from web_push_subscriptions where id=$1",[sid]),"sess-2");
    assert.equal(await value("select web_push_allow('owner-a','test') v"),true);
    assert.equal(await value("select web_push_allow('owner-a','test') v"),false);
    assert.equal(await value("select web_push_allow('owner-b','test') v"),true);
    await db.exec("reset role");
    const owner="owner-a", day="2028-03-01";
    const account=await value("insert into accounts(user_id,name,kind,currency_code) values($1,'Fixture','bank','ARS') returning id v",[owner]);
    const cat=await value("insert into categories(user_id,name,kind) values($1,'Fixture','expense') returning id v",[owner]);
    const expense=await value("insert into fixed_expenses(user_id,name,amount,currency_code,due_day,start_month,account_id,category_id) values($1,'Mensual',20,'ARS',1,'2028-02-01',$2,$3) returning id v",[owner,account,cat]);
    assert.equal(await value("select web_push_due($1,$2) v",[owner,day]),true,"first day detected without sync");
    assert.equal(await value("select web_push_due('owner-b',$1) v",[day]),false);
    assert.equal(await value("select web_push_due($1,'2028-03-02') v",[owner]),false);
    await q("insert into fixed_expense_periods(user_id,expense_id,month,due_date,amount,currency_code) values($1,$2,$3,$3,20,'ARS')",[owner,expense,day]);
    await q("insert into transactions(user_id,kind,amount,currency_code,account_id,category_id,occurred_at,fixed_expense_id,fixed_month) values($1,'expense',20,'ARS',$2,$3,'2028-02-29',$4,$5)",[owner,account,cat,expense,day]);
    assert.equal(await value("select web_push_due($1,$2) v",[owner,day]),false,"already paid");
    await q("insert into fixed_expenses(user_id,name,amount,currency_code,due_day,start_month,account_id,category_id,frequency,due_weekday) values($1,'Semanal',20,'ARS',1,'2028-03-01',$2,$3,'weekly',3)",[owner,account,cat]);
    assert.equal(await value("select web_push_due($1,$2) v",[owner,day]),true,"weekly crossing month without app visits");
    assert.equal(await value("select web_push_due($1,'2028-03-02') v",[owner]),false);
    const card=await value("insert into accounts(user_id,name,kind,currency_code) values($1,'Fixture','credit','ARS') returning id v",[owner]);
    await q("insert into credit_card_configs(account_id,user_id,currency_code,network,tracking_from) values($1,$2,'ARS','visa','2028-01-01')",[card,owner]);
    const bill=await value("insert into credit_card_statements(user_id,account_id,cycle_start,snapshot_close,snapshot_total,closing_date,due_date,recorded_total) values($1,$2,'2028-02-01','2028-02-26',50,'2028-02-26','2028-03-02',50) returning id v",[owner,card]);
    assert.equal(await value("select web_push_due($1,'2028-03-02') v",[owner]),false,"estimated statement alone never wakes a device");
    await q("update credit_card_statements set official_total=50 where id=$1",[bill]);
    assert.equal(await value("select web_push_due($1,'2028-03-02') v",[owner]),true,"confirmed and unpaid");
    await q("update credit_card_statements set official_total=0 where id=$1",[bill]);
    assert.equal(await value("select web_push_due($1,'2028-03-02') v",[owner]),false,"nothing to pay");
    await q("insert into web_push_delivery(subscription_id,local_day) values($1,$2)",[sid,day]);
    await assert.rejects(q("insert into web_push_delivery(subscription_id,local_day) values($1,$2)",[sid,day]),/duplicate/);
    assert.equal((await q("select * from web_push_recheck($1,$2,gen_random_uuid())",[sid,day])).length,0,"stale lease returns no endpoint");
  } finally { await db.close(); }
});