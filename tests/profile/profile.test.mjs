import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import {
  DEFAULT_PROFILE_CONFIG,
  getOwnProfile,
  normalizeProfile,
  saveProfileDollarType,
  saveProfileCurrency,
} from "../../src/features/profile/profile.ts";

const MIGRATIONS_BEFORE_PROFILES = [
  "20261206202040_baseline",
  "20261215180647_planning",
  "20261215194006_fixed_expense_frequency",
  "20261215205850_goal_appearance_and_reservations",
  "20261217112441_harden_privileges_and_fixed_expense_sync",
];

const PROFILES_MIGRATION = "20261217115712_centralize_profiles_and_relations";

test("normalizeProfile y getOwnProfile aplican configuración centralizada por defecto y fallback compatible", async () => {
  assert.deepEqual(normalizeProfile("user_1", null), {
    user_id: "user_1",
    ...DEFAULT_PROFILE_CONFIG,
  });

  assert.deepEqual(
    normalizeProfile("user_1", {
      dollar_type: "bolsa",
      default_currency: "USD",
      timezone: "America/New_York",
    }),
    {
      user_id: "user_1",
      dollar_type: "bolsa",
      default_currency: "USD",
      timezone: "America/New_York",
    },
  );

  // Fallback transparente a user_preferences si un entorno aún no tiene public.profiles.
  const legacyClient = {
    from(table) {
      return {
        select() {
          return {
            eq() {
              return {
                async maybeSingle() {
                  if (table === "profiles") {
                    return { data: null, error: { code: "PGRST205" } };
                  }
                  return { data: { dollar_type: "blue" }, error: null };
                },
              };
            },
          };
        },
      };
    },
  };
  const fallback = await getOwnProfile(legacyClient, "user_legacy");
  assert.equal(fallback.dollar_type, "blue");
  assert.equal(fallback.default_currency, "ARS");

  let upserted = null;
  const writeClient = {
    from(table) {
      return {
        async upsert(payload, options) {
          upserted = { table, payload, options };
          return { error: null };
        },
      };
    },
  };
  await saveProfileDollarType(writeClient, "user_1", "cripto");
  assert.deepEqual(upserted, {
    table: "profiles",
    payload: { user_id: "user_1", dollar_type: "cripto" },
    options: { onConflict: "user_id" },
  });
});

test("centraliza relaciones en public.profiles conservando independencia de tablas auxiliares, RLS y cascada limpia", async () => {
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

    for (const name of MIGRATIONS_BEFORE_PROFILES) {
      await db.exec(
        await readFile(
          new URL("../../supabase/migrations/" + name + ".sql", import.meta.url),
          "utf8",
        ),
      );
    }

    // Crear datos previos a la migración (usuario con cuenta sin user_preferences y otro con user_preferences).
    await db.exec("set role authenticated");
    await login("legacy_only_account");
    await db.exec(
      "insert into accounts(name, kind, currency_code, opening_balance) values ('Efectivo', 'cash', 'ARS', 500)",
    );

    await login("legacy_with_pref");
    await db.exec("insert into user_preferences(dollar_type) values ('bolsa')");
    await db.exec("reset role");

    // Aplicar migración de profiles.
    await db.exec(
      await readFile(
        new URL("../../supabase/migrations/" + PROFILES_MIGRATION + ".sql", import.meta.url),
        "utf8",
      ),
    );

    // 1. Verificar privilegios mínimos sobre public.profiles.
    const { rows: anonProfilePrivs } = await db.query(`
      select privilege_type from information_schema.table_privileges
      where table_schema = 'public' and table_name = 'profiles' and grantee in ('PUBLIC', 'anon')
    `);
    assert.deepEqual(anonProfilePrivs, []);

    const { rows: authProfilePrivs } = await db.query(`
      select privilege_type from information_schema.table_privileges
      where table_schema = 'public' and table_name = 'profiles' and grantee = 'authenticated'
      order by privilege_type
    `);
    assert.deepEqual(
      authProfilePrivs.map(r => r.privilege_type),
      ["INSERT", "SELECT", "UPDATE"],
    );

    // 2. Verificar que todas las 11 tablas de usuario tengan FK hacia public.profiles.
    const { rows: fks } = await db.query(`
      select conrelid::regclass::text as table_name
      from pg_constraint
      where contype = 'f' and confrelid = 'public.profiles'::regclass
      order by table_name
    `);
    assert.equal(fks.length, 11);

    // 3. Verificar backfill de usuarios preexistentes y preservación de dollar_type.
    await db.exec("set role authenticated");
    await login("legacy_only_account");
    const { rows: [p1] } = await db.query(
      "select user_id, dollar_type, default_currency, timezone from public.profiles",
    );
    assert.deepEqual(p1, {
      user_id: "legacy_only_account",
      dollar_type: "oficial",
      default_currency: "ARS",
      timezone: "America/Argentina/Buenos_Aires",
    });

    await login("legacy_with_pref");
    const { rows: [p2] } = await db.query(
      "select user_id, dollar_type from public.profiles",
    );
    assert.deepEqual(p2, { user_id: "legacy_with_pref", dollar_type: "bolsa" });

    // 4. Independencia funcional: usuarios nuevos operando primero en tablas auxiliares o de dominio
    // auto-crean su perfil centralizado sin requerir paso previo.
    await login("new_from_templates");
    await db.exec(
      "insert into account_template_preferences(kind, name, icon, icon_color) values ('wallet', 'Billetera', 'wallet', '#2a78d6')",
    );
    assert.equal(await count("profiles"), 1);

    await login("new_from_seeds");
    await db.exec("select ensure_default_categories()");
    assert.equal(await count("profiles"), 1);
    assert.ok((await count("categories")) >= 18);

    // 5. Sincronización bidireccional profiles <-> user_preferences sin recursión y RLS estricto.
    await login("user_a");
    const { rows: [ensured] } = await db.query("select * from ensure_user_profile()");
    assert.equal(ensured.user_id, "user_a");
    assert.equal(ensured.dollar_type, "oficial");

    await db.exec("update profiles set dollar_type = 'cripto', default_currency = 'USD' where user_id = 'user_a'");
    const { rows: [prefSynced] } = await db.query("select dollar_type from user_preferences");
    assert.equal(prefSynced.dollar_type, "cripto");

    await db.exec("update user_preferences set dollar_type = 'blue' where user_id = 'user_a'");
    const { rows: [profSynced] } = await db.query("select dollar_type, default_currency from profiles");
    assert.deepEqual(profSynced, { dollar_type: "blue", default_currency: "USD" });

    // Poblar todas las tablas de user_a (incluyendo transacción ligada a categoría con ON DELETE RESTRICT).
    const { rows: [{ id: accId }] } = await db.query(
      "insert into accounts(name, kind, currency_code, opening_balance) values ('Banco A', 'bank', 'ARS', 10000) returning id",
    );
    const { rows: [{ id: catId }] } = await db.query(
      "insert into categories(name, kind) values ('Servicios A', 'expense') returning id",
    );
    await db.query(
      "insert into transactions(kind, amount, currency_code, account_id, category_id, note) values ('expense', 1500, 'ARS', $1, $2, 'Luz')",
      [accId, catId],
    );
    await db.query(
      "insert into fixed_expenses(name, amount, currency_code, due_day, start_month, account_id, category_id) values ('Internet', 2000, 'ARS', 10, '2026-01-01', $1, $2)",
      [accId, catId],
    );
    await db.exec("select sync_fixed_expense_periods()");
    await db.query(
      "insert into savings_goals(name, amount, currency_code, saved, account_id) values ('Fondo', 5000, 'ARS', 1000, $1)",
      [accId],
    );
    await db.exec(
      "insert into account_template_preferences(kind, name, icon, icon_color) values ('bank', 'Banco Principal', 'bank', '#1565a8')",
    );

    // 6. Aislamiento RLS: user_b no ve ni modifica el perfil de user_a, ni puede borrar directo de profiles.
    await login("user_b");
    assert.equal(await count("profiles"), 0);
    await assert.rejects(
      db.exec("insert into profiles(user_id, dollar_type) values ('user_a', 'oficial')"),
      /row-level security/,
    );
    await assert.rejects(
      db.exec("insert into accounts(user_id, name, kind, currency_code) values ('victim_x', 'Fake', 'cash', 'ARS')"),
      /row-level security/,
    );
    await db.exec("insert into accounts(name, kind, currency_code) values ('Caja B', 'cash', 'USD')");
    assert.equal(await count("profiles"), 1);
    await assert.rejects(db.exec("delete from profiles"), /permission denied/);

    // 7. Reset y eliminación completa en cascada desde public.profiles para user_a.
    await login("user_a");
    await db.exec("select reset_own_finance_data('movements', 'BORRAR MOVIMIENTOS')");
    assert.equal(await count("transactions"), 0);
    assert.equal(await count("profiles"), 1);
    assert.equal(await count("accounts"), 1);

    // Volver a insertar transacción ligada a categoría para probar cascada completa con ON DELETE RESTRICT activo.
    await db.query(
      "insert into transactions(kind, amount, currency_code, account_id, category_id) values ('expense', 500, 'ARS', $1, $2)",
      [accId, catId],
    );

    await db.exec("select reset_own_finance_data('reset', 'EMPEZAR DE CERO')");
    assert.equal(await count("accounts"), 0);
    assert.equal(await count("categories"), 0);
    assert.equal(await count("fixed_expenses"), 0);
    assert.equal(await count("savings_goals"), 0);
    const { rows: [afterReset] } = await db.query(
      "select dollar_type, default_currency, timezone from profiles",
    );
    assert.deepEqual(afterReset, DEFAULT_PROFILE_CONFIG);

    // Re-crear grafo completo con transacción + categoría: probar delete_account y cascada directa ON DELETE CASCADE desde profiles.
    const { rows: [{ id: acc2 }] } = await db.query(
      "insert into accounts(name, kind, currency_code) values ('Banco A2', 'bank', 'ARS') returning id",
    );
    const { rows: [{ id: cat2 }] } = await db.query(
      "insert into categories(name, kind) values ('Hogar A2', 'expense') returning id",
    );
    await db.query(
      "insert into transactions(kind, amount, currency_code, account_id, category_id) values ('expense', 300, 'ARS', $1, $2)",
      [acc2, cat2],
    );
    await db.exec("select reset_own_finance_data('delete_account', 'ELIMINAR MI CUENTA')");
    for (const table of [
      "accounts",
      "categories",
      "transactions",
      "fixed_expenses",
      "fixed_expense_periods",
      "savings_goals",
      "account_template_preferences",
      "category_default_seeds",
      "finance_import_batches",
      "finance_bundle_batches",
    ]) {
      assert.equal(await count(table), 0, `${table} debe quedar vacía tras delete_account`);
    }

    // Y probar ON DELETE CASCADE real eliminando el nodo raíz public.profiles con grafo completo activo.
    const { rows: [{ id: acc3 }] } = await db.query(
      "insert into accounts(name, kind, currency_code) values ('Banco A3', 'bank', 'ARS') returning id",
    );
    const { rows: [{ id: cat3 }] } = await db.query(
      "insert into categories(name, kind) values ('Hogar A3', 'expense') returning id",
    );
    await db.query(
      "insert into transactions(kind, amount, currency_code, account_id, category_id) values ('expense', 400, 'ARS', $1, $2)",
      [acc3, cat3],
    );
    await db.exec("reset role");
    await db.exec("delete from public.profiles where user_id = 'user_a'");
    await db.exec("set role authenticated");
    await login("user_a");
    for (const table of [
      "profiles",
      "accounts",
      "categories",
      "transactions",
      "user_preferences",
    ]) {
      assert.equal(await count(table), 0, `${table} debe eliminarse en cascada al borrar el perfil raíz`);
    }

    // user_b conserva intactos su perfil y su cuenta.
    await login("user_b");
    assert.equal(await count("profiles"), 1);
    assert.equal(await count("accounts"), 1);
  } finally {
    await db.close();
  }
});

test("la moneda principal se guarda en el perfil propio sin cambiar la cotización", async () => {
  const calls = [];
  const client = {
    async rpc(name) { calls.push(name); return { data: {}, error: null }; },
    from(table) { calls.push(table); return this; },
    update(payload) { calls.push(payload); return this; },
    eq(column, value) { calls.push([column, value]); return this; },
    select(column) { calls.push(column); return this; },
    async single() { return { data: { user_id: "fixture_user" }, error: null }; },
  };
  await saveProfileCurrency(client, "fixture_user", "USD");
  assert.deepEqual(calls, ["ensure_user_profile", "profiles", { default_currency: "USD" }, ["user_id", "fixture_user"], "user_id"]);
});
