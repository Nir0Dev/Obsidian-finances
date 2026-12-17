import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const MIGRATIONS = [
  "20261206202040_baseline",
  "20261215180647_planning",
  "20261215194006_fixed_expense_frequency",
  "20261215205850_goal_appearance_and_reservations",
  "20261217112441_harden_privileges_and_fixed_expense_sync",
  "20261217115712_centralize_profiles_and_relations",
  "20261217140000_account_methods_and_balance",
];

test("el saldo actual en 0 desasigna movimientos y los métodos personalizados respetan RLS y reset", async () => {
  const db = new PGlite();
  const login = async sub =>
    db.query("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify({ sub, role: "authenticated" }),
    ]);
  const count = async table =>
    (await db.query("select count(*)::int as n from public." + table)).rows[0].n;

  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create function auth.jwt() returns jsonb language sql stable
        as $$select current_setting('request.jwt.claims')::jsonb$$;
      grant usage on schema auth to authenticated;
    `);

    for (const name of MIGRATIONS) {
      await db.exec(
        await readFile(
          new URL("../../supabase/migrations/" + name + ".sql", import.meta.url),
          "utf8",
        ),
      );
    }

    await db.exec("set role authenticated");
    await login("user_a");

    const { rows: [{ id: catIncome }] } = await db.query(
      "insert into categories(name, kind) values ('Sueldo', 'income') returning id",
    );
    const { rows: [{ id: catExpense }] } = await db.query(
      "insert into categories(name, kind) values ('Comida', 'expense') returning id",
    );
    const { rows: [{ id: accountA }] } = await db.query(
      "insert into accounts(name, kind, currency_code, opening_balance) values ('Mercado Pago', 'wallet', 'ARS', 5000) returning id",
    );
    const { rows: [{ id: accountB }] } = await db.query(
      "insert into accounts(name, kind, currency_code, opening_balance) values ('Banco', 'bank', 'ARS', 1000) returning id",
    );
    const { rows: [{ id: accountC }] } = await db.query(
      "insert into accounts(name, kind, currency_code, opening_balance) values ('Efectivo', 'cash', 'ARS', 0) returning id",
    );
    await db.query(
      "insert into transactions(kind, amount, currency_code, account_id, category_id) values ('income', 1000, 'ARS', $1, $2)",
      [accountA, catIncome],
    );
    await db.query(
      "insert into transactions(kind, amount, currency_code, account_id, category_id) values ('expense', 400, 'ARS', $1, $2)",
      [accountA, catExpense],
    );
    const { rows: [{ id: tTransferOut }] } = await db.query(
      "insert into transactions(kind, amount, currency_code, account_id, transfer_account_id) values ('transfer', 700, 'ARS', $1, $2) returning id",
      [accountA, accountB],
    );
    const { rows: [{ id: tTransferIn }] } = await db.query(
      "insert into transactions(kind, amount, currency_code, account_id, transfer_account_id) values ('transfer', 200, 'ARS', $1, $2) returning id",
      [accountC, accountA],
    );

    const rpc = (id, name, kind, icon, iconColor, balance) => db.query(
      "select public.update_account_with_balance($1, $2, $3, 'ARS', $4, $5, $6)",
      [id, name, kind, icon, iconColor, balance],
    );
    const account = async id =>
      (await db.query(
        "select name, kind, opening_balance::float8 as balance, icon, icon_color from accounts where id = $1",
        [id],
      )).rows[0];
    const assigned = async id =>
      (await db.query(
        "select count(*)::int as n from transactions where account_id = $1 or transfer_account_id = $1",
        [id],
      )).rows[0].n;

    // Guardar el mismo saldo actual solo actualiza metadatos y conserva movimientos.
    await rpc(accountA, "Mercado Pago", "wallet", "wallet", "#3987e5", 5100);
    assert.deepEqual(await account(accountA), {
      name: "Mercado Pago",
      kind: "wallet",
      balance: 5000,
      icon: "wallet",
      icon_color: "#3987e5",
    });
    assert.equal(await assigned(accountA), 4);

    // Poner el saldo en 0 desasigna ingresos/egresos y limpia ambos lados de transferencias.
    await rpc(accountA, "Mercado Pago 2", "wallet", null, null, 0);
    assert.deepEqual(await account(accountA), {
      name: "Mercado Pago 2",
      kind: "wallet",
      balance: 0,
      icon: null,
      icon_color: null,
    });
    assert.equal(await assigned(accountA), 0);
    const { rows: transfers } = await db.query(
      "select account_id, transfer_account_id from transactions where id = any($1::uuid[])",
      [[tTransferOut, tTransferIn]],
    );
    for (const transfer of transfers) {
      assert.equal(transfer.account_id, null);
      assert.equal(transfer.transfer_account_id, null);
    }
    const { rows: [unassignedNet] } = await db.query(
      "select coalesce(sum(case kind when 'income' then amount else -amount end), 0)::float8 as net from transactions where account_id is null and kind in ('income', 'expense')",
    );
    assert.equal(unassignedNet.net, 600);

    // Un saldo distinto de cero conserva movimientos y ajusta solo el saldo inicial.
    const { rows: [{ id: accountD }] } = await db.query(
      "insert into accounts(name, kind, currency_code, opening_balance) values ('Ahorro', 'bank', 'ARS', 100) returning id",
    );
    await db.query(
      "insert into transactions(kind, amount, currency_code, account_id, category_id) values ('income', 50, 'ARS', $1, $2)",
      [accountD, catIncome],
    );
    await rpc(accountD, "Ahorro", "bank", null, null, 1000);
    assert.equal((await account(accountD)).balance, 950);
    assert.equal(await assigned(accountD), 1);
    await rpc(accountD, "Ahorro", "bank", null, null, -250);
    assert.equal((await account(accountD)).balance, -300);
    assert.equal(await assigned(accountD), 1);

    // Si el saldo ya era 0, guardar 0 no desasigna movimientos.
    const { rows: [{ id: accountF }] } = await db.query(
      "insert into accounts(name, kind, currency_code, opening_balance) values ('Justo', 'cash', 'ARS', 0) returning id",
    );
    await db.query(
      "insert into transactions(kind, amount, currency_code, account_id, category_id) values ('income', 100, 'ARS', $1, $2)",
      [accountF, catIncome],
    );
    await db.query(
      "insert into transactions(kind, amount, currency_code, account_id, category_id) values ('expense', 100, 'ARS', $1, $2)",
      [accountF, catExpense],
    );
    await rpc(accountF, "Justo 2", "cash", null, null, 0);
    assert.equal((await account(accountF)).name, "Justo 2");
    assert.equal(await assigned(accountF), 2);

    // Validaciones de icono y de cuenta ajena.
    await assert.rejects(
      () => rpc(accountD, "Ahorro", "bank", "wallet", null, 10),
      /Icono inválido/,
    );
    await assert.rejects(
      () => db.exec("update accounts set icon = 'wallet' where id = '" + accountD + "'"),
      /accounts_icon_pair_check/,
    );

    // Métodos personalizados: pertenencia, unicidad, validación y RLS.
    const { rows: [method] } = await db.query(
      "insert into account_methods(name, kind, icon, icon_color) values ('Brubank', 'bank', 'landmark', '#1565a8') returning id, user_id",
    );
    assert.equal(method.user_id, "user_a");
    await assert.rejects(
      () => db.exec(
        "insert into account_methods(name, kind, icon, icon_color) values ('Brubank', 'wallet', 'wallet', '#3987e5')",
      ),
      /duplicate key/,
    );
    await assert.rejects(
      () => db.exec(
        "insert into account_methods(name, kind, icon, icon_color) values ('Mal', 'cash', '<script>', '#3987e5')",
      ),
      /account_methods_icon_check/,
    );

    await login("user_b");
    const { rows: [{ id: accountBUser }] } = await db.query(
      "insert into accounts(name, kind, currency_code, opening_balance) values ('Ajena', 'cash', 'ARS', 0) returning id",
    );
    await assert.rejects(() => rpc(accountA, "Hackeo", "wallet", null, null, 0), /Cuenta no encontrada/);
    assert.equal((await db.query("select id from account_methods")).rows.length, 0);
    assert.equal((await db.query("select id from accounts where id = $1", [accountBUser])).rows.length, 1);
    await assert.rejects(
      () => db.exec(
        "insert into account_methods(user_id, name, kind, icon, icon_color) values ('user_a', 'Intruso', 'cash', 'cash', '#898781')",
      ),
      /row-level security policy/,
    );

    // El reinicio parcial conserva métodos; el reinicio total los elimina.
    await login("user_a");
    await db.query("select public.reset_own_finance_data('movements', 'BORRAR MOVIMIENTOS')");
    assert.equal(await count("account_methods"), 1);
    await db.query("select public.reset_own_finance_data('reset', 'EMPEZAR DE CERO')");
    assert.equal(await count("account_methods"), 0);
    assert.equal(await count("accounts"), 0);
    assert.equal(await count("profiles"), 1);
  } finally {
    await db.close();
  }
});
