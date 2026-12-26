import assert from "node:assert/strict";
import test from "node:test";
import { createMigratedTestDb } from "../helpers/pglite-db.mjs";

async function asAuthenticated(db, userId, fn) {
  await db.exec("begin");
  try {
    await db.exec("set local role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userId }),
    ]);
    const result = await fn();
    await db.exec("commit");
    return result;
  } catch (error) {
    await db.exec("rollback");
    throw error;
  }
}

async function asServiceRole(db, fn) {
  await db.exec("begin");
  try {
    await db.exec("set local role service_role");
    const result = await fn();
    await db.exec("commit");
    return result;
  } catch (error) {
    await db.exec("rollback");
    throw error;
  }
}

async function seedFullUserFixture(db, userId, suffix) {
  const seeded = await asAuthenticated(db, userId, async () => {
    await db.query(
      `insert into public.profiles (user_id, dollar_type, default_currency)
       values ($1, 'blue', 'ARS')
       on conflict (user_id) do update set dollar_type = 'blue'`,
      [userId],
    );
    await db.query(
      `select * from public.record_legal_acceptance('2026-12-v1', true, true, 'sign_up')`,
    );
    const { rows: [acc] } = await db.query(
      `insert into public.accounts (name, kind, currency_code, opening_balance)
       values ($1, 'bank', 'ARS', 10000) returning id`,
      [`Banco ${suffix}`],
    );
    const { rows: [cardAcc] } = await db.query(
      `insert into public.accounts (name, kind, currency_code, opening_balance)
       values ($1, 'credit', 'ARS', 0) returning id`,
      [`Visa ${suffix}`],
    );
    const { rows: [cat] } = await db.query(
      `insert into public.categories (name, kind, icon, icon_color)
       values ($1, 'expense', 'coffee', '#9085e9') returning id`,
      [`Comida ${suffix}`],
    );
    const { rows: [tx] } = await db.query(
      `insert into public.transactions (kind, account_id, category_id, currency_code, amount, note, occurred_at)
       values ('expense', $1, $2, 'ARS', 2500, $3, now()) returning id`,
      [acc.id, cat.id, `Almuerzo ${suffix}`],
    );
    const { rows: [fixed] } = await db.query(
      `insert into public.fixed_expenses (name, amount, currency_code, due_day, start_month, account_id, category_id)
       values ($1, 15000, 'ARS', 10, '2026-12-01', $2, $3) returning id`,
      [`Internet ${suffix}`, acc.id, cat.id],
    );
    await db.query(
      `insert into public.fixed_expense_periods (expense_id, month, due_date, amount, currency_code)
       values ($1, '2026-12-01', '2026-12-10', 15000, 'ARS')`,
      [fixed.id],
    );
    await db.query(
      `insert into public.savings_goals (name, amount, currency_code, saved)
       values ($1, 100000, 'ARS', 5000)`,
      [`Fondo ${suffix}`],
    );
    await db.query(
      `insert into public.account_methods (name, kind, icon, icon_color)
       values ($1, 'bank', 'landmark', '#1565a8')`,
      [`Metodo ${suffix}`],
    );
    await db.query(
      `insert into public.account_template_preferences (kind, name, icon, icon_color)
       values ('wallet', $1, 'wallet', '#9085e9')`,
      [`Billetera ${suffix}`],
    );
    await db.query(
      `insert into public.assistant_memories (memory_type, merchant_key, merchant_label, kind, category_id)
       values ('category_rule', $1, $2, 'expense', $3)`,
      [`cafe ${suffix}`, `Cafe ${suffix}`, cat.id],
    );
    const zeroVec = `[${Array(1024).fill(0).join(",")}]`;
    await db.query(
      `insert into public.assistant_embeddings (source_type, source_id, transaction_id, model, content_hash, content_text, embedding)
       values ('transaction', $1, $1, 'baai/bge-m3', $2, $3, $4::vector)`,
      [tx.id, `hash-${suffix}`, `Almuerzo ${suffix}`, zeroVec],
    );
    return { accId: acc.id, cardAccId: cardAcc.id, txId: tx.id };
  });

  await db.query(
    `insert into public.credit_card_configs (user_id, account_id, currency_code, bank, network, last_four, credit_limit, closing_day, due_day, tracking_from)
     values ($1, $2, 'ARS', 'Banco Test', 'visa', '4242', 500000, 20, 5, '2026-12-01')`,
    [userId, seeded.cardAccId],
  );

  await asServiceRole(db, async () => {
    const p256dh = `B${"a".repeat(86)}`;
    const authSecret = "b".repeat(22);
    const { rows: [sub] } = await db.query(
      `insert into public.web_push_subscriptions (owner_id, session_id, endpoint, p256dh, auth_secret, expires_at)
       values ($1, $2, $3, $4, $5, now() + interval '30 days') returning id`,
      [userId, `sess_${suffix}`, `https://fcm.googleapis.com/wp/token_${suffix}`, p256dh, authSecret],
    );
    await db.query(
      `insert into public.web_push_delivery (subscription_id, local_day) values ($1, '2026-12-26')`,
      [sub.id],
    );
    await db.query(
      `insert into public.web_push_rate (owner_id, action, used_at) values ($1, 'subscribe', now())`,
      [userId],
    );
    await db.query(
      `insert into public.alert_inbox (owner_id, occurrence_key, kind, source_id, period_key, due_date, title)
       values ($1, $2, 'fixed_expense', gen_random_uuid(), '2026-12-01', '2026-12-27', $3)`,
      [userId, `fixed_expense:${suffix}`, `Alerta ${suffix}`],
    );
    await db.query(
      `insert into public.assistant_participants (user_id, enabled, consented_at, consent_version)
       values ($1, true, now(), '2026-12-v5')`,
      [userId],
    );
    await db.query(
      `insert into public.assistant_messages (user_id, role, content) values ($1, 'user', $2)`,
      [userId, `Hola ${suffix}`],
    );
    await db.query(
      `insert into public.assistant_requests (user_id, request_id, status)
       values ($1, gen_random_uuid(), 'completed')`,
      [userId],
    );
    await db.query(
      `insert into public.assistant_operations (request_id, user_id, operation)
       values (gen_random_uuid(), $1, 'create')`,
      [userId],
    );
    await db.query(
      `insert into public.assistant_usage (user_id, month, total_tokens, cost_usd, requests_count)
       values ($1, '2026-12', 120, 0.0002, 1)`,
      [userId],
    );
    await db.query(
      `insert into public.assistant_budget_reservations (user_id, month, amount_usd)
       values ($1, '2026-12', 0.02)`,
      [userId],
    );
    await db.query(
      `insert into public.legal_acceptances (user_id, purpose, document_version, source)
       values ($1, 'ai_assistant', '2026-12-v5', 'assistant_consent')`,
      [userId],
    );
  });
}

async function countUserRowsAcrossAllTables(db, userId) {
  const userIdTables = [
    ["profiles", "user_id"],
    ["user_preferences", "user_id"],
    ["legal_acceptances", "user_id"],
    ["accounts", "user_id"],
    ["categories", "user_id"],
    ["transactions", "user_id"],
    ["account_balance_moves", "user_id"],
    ["finance_import_batches", "user_id"],
    ["finance_bundle_batches", "user_id"],
    ["fixed_expenses", "user_id"],
    ["fixed_expense_periods", "user_id"],
    ["savings_goals", "user_id"],
    ["account_methods", "user_id"],
    ["account_template_preferences", "user_id"],
    ["category_default_seeds", "user_id"],
    ["credit_card_configs", "user_id"],
    ["credit_card_statements", "user_id"],
    ["credit_card_payments", "user_id"],
    ["credit_card_adjustments", "user_id"],
    ["credit_card_events", "user_id"],
    ["alert_inbox", "owner_id"],
    ["web_push_subscriptions", "owner_id"],
    ["web_push_rate", "owner_id"],
    ["assistant_participants", "user_id"],
    ["assistant_messages", "user_id"],
    ["assistant_requests", "user_id"],
    ["assistant_operations", "user_id"],
    ["assistant_usage", "user_id"],
    ["assistant_budget_reservations", "user_id"],
    ["assistant_embeddings", "user_id"],
    ["assistant_memories", "user_id"],
  ];

  const counts = {};
  for (const [table, col] of userIdTables) {
    const { rows } = await db.query(`select count(*)::int as c from public.${table} where ${col} = $1`, [userId]);
    counts[table] = rows[0].c;
  }
  const { rows: deliveryRows } = await db.query(
    `select count(*)::int as c
       from public.web_push_delivery d
       join public.web_push_subscriptions s on s.id = d.subscription_id
      where s.owner_id = $1`,
    [userId],
  );
  counts.web_push_delivery = deliveryRows[0].c;
  return counts;
}

test("SQL: legal_acceptances impide suplantación, omisiones, duplicados y aísla por usuario con RLS", async () => {
  const db = await createMigratedTestDb();
  try {
    // 1. Escritura directa desde authenticated bloqueada (solo servidor / RPC).
    await assert.rejects(
      () =>
        asAuthenticated(db, "user_a", () =>
          db.query(
            `insert into public.legal_acceptances (user_id, purpose, document_version)
             values ('user_a', 'terms_and_privacy', '2026-12-v1')`,
          ),
        ),
      /permission denied/i,
    );

    // 2. Omisión de cualquiera de las casillas obligatorias rechazada por RPC.
    await assert.rejects(
      () =>
        asAuthenticated(db, "user_a", () =>
          db.query(`select * from public.record_legal_acceptance('2026-12-v1', false, true, 'sign_up')`),
        ),
      /18 años/,
    );
    await assert.rejects(
      () =>
        asAuthenticated(db, "user_a", () =>
          db.query(`select * from public.record_legal_acceptance('2026-12-v1', true, false, 'sign_up')`),
        ),
      /18 años/,
    );

    // 3. Registro válido + idempotencia (sin duplicados al reenviar).
    const first = await asAuthenticated(db, "user_a", () =>
      db.query(`select purpose, document_version from public.record_legal_acceptance('2026-12-v1', true, true, 'sign_up')`),
    );
    assert.deepEqual(first.rows, [
      { purpose: "age_18_plus", document_version: "2026-12-v1" },
      { purpose: "terms_and_privacy", document_version: "2026-12-v1" },
    ]);

    const second = await asAuthenticated(db, "user_a", () =>
      db.query(`select purpose, document_version from public.record_legal_acceptance('2026-12-v1', true, true, 'onboarding_gate')`),
    );
    assert.equal(second.rows.length, 2);

    // 4. Nueva versión sustancial conserva el historial anterior y registra la nueva versión.
    await asAuthenticated(db, "user_a", () =>
      db.query(`select * from public.record_legal_acceptance('2027-01-v2', true, true, 'reconsent_gate')`),
    );

    const rowsA = await asAuthenticated(db, "user_a", () =>
      db.query(`select purpose, document_version from public.legal_acceptances order by document_version, purpose`),
    );
    assert.equal(rowsA.rows.length, 4);

    // 5. Aislamiento RLS: user_b no ve las constancias de user_a ni puede ejecutar delete_user_data_for.
    const rowsB = await asAuthenticated(db, "user_b", () =>
      db.query(`select * from public.legal_acceptances`),
    );
    assert.equal(rowsB.rows.length, 0);

    await assert.rejects(
      () =>
        asAuthenticated(db, "user_b", () =>
          db.query(`select public.delete_user_data_for('user_a')`),
        ),
      /permission denied/i,
    );

    // 6. Revocación y nueva aceptación del consentimiento de IA (índice único parcial where revoked_at is null).
    await asServiceRole(db, async () => {
      await db.query(
        `insert into public.legal_acceptances (user_id, purpose, document_version, source)
         values ('user_a', 'ai_assistant', '2026-12-v5', 'assistant_consent')`,
      );
      await db.query(
        `update public.legal_acceptances set revoked_at = now()
          where user_id = 'user_a' and purpose = 'ai_assistant' and revoked_at is null`,
      );
      await db.query(
        `insert into public.legal_acceptances (user_id, purpose, document_version, source)
         values ('user_a', 'ai_assistant', '2026-12-v5', 'assistant_consent')`,
      );
      const { rows } = await db.query(
        `select revoked_at is not null as revoked
           from public.legal_acceptances
          where user_id = 'user_a' and purpose = 'ai_assistant'
          order by accepted_at asc`,
      );
      assert.equal(rows.length, 2);
      assert.equal(rows.filter((r) => r.revoked).length, 1);
      assert.equal(rows.filter((r) => !r.revoked).length, 1);
    });
  } finally {
    await db.close();
  }
});

test("SQL: reset y borrado integral (delete_account y webhook user.deleted) limpian IA, push, alertas y perfil sin tocar a otro usuario", async () => {
  const db = await createMigratedTestDb();
  try {
    await seedFullUserFixture(db, "user_alpha", "alpha");
    await seedFullUserFixture(db, "user_beta", "beta");

    const beforeBeta = await countUserRowsAcrossAllTables(db, "user_beta");
    assert.ok(beforeBeta.transactions > 0);
    assert.ok(beforeBeta.web_push_subscriptions > 0);
    assert.ok(beforeBeta.assistant_messages > 0);
    assert.ok(beforeBeta.legal_acceptances > 0);

    // 1. Modo "reset" (Empezar de cero) en user_alpha: borra datos financieros, alertas y chat/vectores/recuerdos,
    // pero conserva cuenta, constancias legales, suscripción push y cupo mensual del piloto.
    await asAuthenticated(db, "user_alpha", () =>
      db.query(`select public.reset_own_finance_data('reset', 'EMPEZAR DE CERO')`),
    );

    const afterResetAlpha = await countUserRowsAcrossAllTables(db, "user_alpha");
    assert.equal(afterResetAlpha.transactions, 0);
    assert.equal(afterResetAlpha.accounts, 0);
    assert.equal(afterResetAlpha.fixed_expenses, 0);
    assert.equal(afterResetAlpha.fixed_expense_periods, 0);
    assert.equal(afterResetAlpha.savings_goals, 0);
    assert.equal(afterResetAlpha.alert_inbox, 0);
    assert.equal(afterResetAlpha.assistant_messages, 0);
    assert.equal(afterResetAlpha.assistant_embeddings, 0);
    assert.equal(afterResetAlpha.assistant_memories, 0);
    assert.equal(afterResetAlpha.assistant_operations, 0);
    assert.equal(afterResetAlpha.assistant_requests, 0);
    assert.ok(afterResetAlpha.legal_acceptances > 0, "Empezar de cero conserva constancias legales");
    assert.ok(afterResetAlpha.web_push_subscriptions > 0, "Empezar de cero conserva push del dispositivo");
    assert.ok(afterResetAlpha.assistant_usage > 0, "Empezar de cero conserva control de cupo mensual");

    // 2. Modo "delete_account" en user_alpha: borrado integral en TODAS las tablas de usuario.
    await asAuthenticated(db, "user_alpha", () =>
      db.query(`select public.reset_own_finance_data('delete_account', 'ELIMINAR MI CUENTA')`),
    );
    const afterDeleteAlpha = await countUserRowsAcrossAllTables(db, "user_alpha");
    for (const [table, count] of Object.entries(afterDeleteAlpha)) {
      assert.equal(count, 0, `delete_account dejó ${count} filas en ${table}`);
    }

    // user_beta debe permanecer 100% intacto.
    const stillBeta = await countUserRowsAcrossAllTables(db, "user_beta");
    assert.deepEqual(stillBeta, beforeBeta);

    // 3. Webhook user.deleted (delete_user_data_for como service_role) en user_beta: borrado integral.
    await asServiceRole(db, () =>
      db.query(`select public.delete_user_data_for('user_beta')`),
    );
    const afterWebhookBeta = await countUserRowsAcrossAllTables(db, "user_beta");
    for (const [table, count] of Object.entries(afterWebhookBeta)) {
      assert.equal(count, 0, `delete_user_data_for dejó ${count} filas en ${table}`);
    }
  } finally {
    await db.close();
  }
});
