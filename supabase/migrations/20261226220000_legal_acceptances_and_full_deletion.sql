-- Obsidian Finances | Legal Acceptances & Integral Account Deletion (V1)
-- 1. Stores server-validated legal acceptances (18+ declaration, Terms & Privacy, optional AI consent)
--    with RLS isolation, anti-spoofing server-only writes, and duplicate prevention.
-- 2. Completes integral deletion across all user-owned tables (including profiles, alert_inbox,
--    web_push_*, assistant_*, fixed_expense_periods, and legal_acceptances) for both self-service
--    account deletion and Clerk user.deleted webhooks.

create table public.legal_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id text not null check (length(btrim(user_id)) between 1 and 200),
  purpose text not null check (purpose in ('age_18_plus', 'terms_and_privacy', 'ai_assistant')),
  document_version text not null check (length(btrim(document_version)) between 1 and 64),
  accepted_at timestamptz not null default now(),
  revoked_at timestamptz,
  source text not null default 'onboarding_gate'
    check (source in ('sign_up', 'onboarding_gate', 'reconsent_gate', 'assistant_consent', 'settings')),
  constraint legal_acceptances_revoked_after_accepted
    check (revoked_at is null or revoked_at >= accepted_at)
);

create unique index legal_acceptances_active_uidx
  on public.legal_acceptances (user_id, purpose, document_version)
  where revoked_at is null;

create index legal_acceptances_user_accepted_idx
  on public.legal_acceptances (user_id, accepted_at desc);

alter table public.legal_acceptances enable row level security;

revoke all on table public.legal_acceptances from public, anon, authenticated;
grant select on table public.legal_acceptances to authenticated;
grant select, insert, update, delete on table public.legal_acceptances to service_role;

create policy legal_acceptances_select on public.legal_acceptances
  for select to authenticated
  using (user_id = (select auth.jwt()->>'sub'));

-- Server-validated acceptance RPC for authenticated users.
-- Derives user_id strictly from the verified Clerk JWT, enforces both mandatory checkboxes,
-- and prevents duplicate active records for the same version.
create or replace function public.record_legal_acceptance(
  p_version text,
  p_age_confirmed boolean,
  p_terms_privacy_accepted boolean,
  p_source text default 'onboarding_gate'
)
returns table (
  purpose text,
  document_version text,
  accepted_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_user text := nullif(btrim(coalesce(auth.jwt()->>'sub', '')), '');
  v_version text := nullif(btrim(coalesce(p_version, '')), '');
  v_source text := coalesce(nullif(btrim(coalesce(p_source, '')), ''), 'onboarding_gate');
begin
  if v_user is null then
    raise insufficient_privilege using message = 'Sesión requerida.';
  end if;

  if v_version is null or length(v_version) > 64 then
    raise check_violation using message = 'Versión legal inválida.';
  end if;

  if p_age_confirmed is distinct from true or p_terms_privacy_accepted is distinct from true then
    raise check_violation using message = 'Debés confirmar que tenés 18 años o más y aceptar los Términos y la Política de privacidad.';
  end if;

  if v_source not in ('sign_up', 'onboarding_gate', 'reconsent_gate', 'settings') then
    raise check_violation using message = 'Origen de aceptación inválido.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('legal-accept:' || v_user, 0));

  insert into public.legal_acceptances (user_id, purpose, document_version, source)
  values (v_user, 'age_18_plus', v_version, v_source)
  on conflict (user_id, purpose, document_version) where revoked_at is null
  do nothing;

  insert into public.legal_acceptances (user_id, purpose, document_version, source)
  values (v_user, 'terms_and_privacy', v_version, v_source)
  on conflict (user_id, purpose, document_version) where revoked_at is null
  do nothing;

  return query
  select la.purpose, la.document_version, la.accepted_at
    from public.legal_acceptances la
   where la.user_id = v_user
     and la.document_version = v_version
     and la.purpose in ('age_18_plus', 'terms_and_privacy')
     and la.revoked_at is null
   order by la.purpose asc;
end;
$$;

revoke all on function public.record_legal_acceptance(text, boolean, boolean, text) from public, anon, authenticated;
grant execute on function public.record_legal_acceptance(text, boolean, boolean, text) to authenticated;

-- Internal helper for integral deletion of all user data across all application tables.
-- Called only by reset_own_finance_data(delete_account) and delete_user_data_for (service_role webhook).
create or replace function public.delete_user_data_internal(p_user_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  u text := nullif(btrim(coalesce(p_user_id, '')), '');
begin
  if u is null then
    raise check_violation using message = 'Usuario inválido.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(u, 0));

  -- 1. Credit card ledger and configuration
  delete from public.credit_card_payments where user_id = u;
  delete from public.credit_card_adjustments where user_id = u;
  delete from public.credit_card_statements where user_id = u;
  delete from public.credit_card_events where user_id = u;
  delete from public.credit_card_configs where user_id = u;
  delete from public.credit_card_posting_context where owner_id = u;

  -- 2. AI assistant data (messages, memories, vectors, operations, requests, budget, participant)
  delete from public.assistant_memories where user_id = u;
  delete from public.assistant_embeddings where user_id = u;
  delete from public.assistant_operations where user_id = u;
  delete from public.assistant_messages where user_id = u;
  delete from public.assistant_requests where user_id = u;
  delete from public.assistant_budget_reservations where user_id = u;
  delete from public.assistant_usage where user_id = u;
  delete from public.assistant_participants where user_id = u;

  -- 3. Alerts inbox and Web Push credentials (web_push_delivery cascades from web_push_subscriptions)
  delete from public.alert_inbox where owner_id = u;
  delete from public.web_push_subscriptions where owner_id = u;
  delete from public.web_push_rate where owner_id = u;

  -- 4. Core financial ledger, imports, and planning
  delete from public.transactions where user_id = u;
  delete from public.account_balance_moves where user_id = u;
  delete from public.finance_bundle_batches where user_id = u;
  delete from public.finance_import_batches where user_id = u;
  delete from public.fixed_expense_periods where user_id = u;
  delete from public.fixed_expenses where user_id = u;
  delete from public.savings_goals where user_id = u;
  delete from public.accounts where user_id = u;
  delete from public.categories where user_id = u;
  delete from public.account_methods where user_id = u;
  delete from public.account_template_preferences where user_id = u;
  delete from public.category_default_seeds where user_id = u;

  -- 5. Preferences, legal acceptance records, and profile (delete profiles last so trigger-synced
  --    user_preferences rows cascade cleanly without leaving orphaned rows)
  delete from public.user_preferences where user_id = u;
  delete from public.legal_acceptances where user_id = u;
  delete from public.profiles where user_id = u;
end;
$$;

revoke all on function public.delete_user_data_internal(text) from public, anon, authenticated, service_role;

-- Service-role RPC for Clerk user.deleted webhook synchronization.
create or replace function public.delete_user_data_for(p_user_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.delete_user_data_internal(p_user_id);
end;
$$;

revoke all on function public.delete_user_data_for(text) from public, anon, authenticated;
grant execute on function public.delete_user_data_for(text) to service_role;

-- Updated reset_own_finance_data covering assistant, alert inbox, push, profile, and legal records.
create or replace function public.reset_own_finance_data(p_mode text, p_confirmation text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  u text := nullif(btrim(coalesce(auth.jwt()->>'sub', '')), '');
begin
  if u is null then raise insufficient_privilege; end if;
  if p_mode is null or p_mode not in ('movements', 'reset', 'delete_account') then raise check_violation; end if;
  if p_confirmation is distinct from (
    case p_mode
      when 'movements' then 'BORRAR MOVIMIENTOS'
      when 'reset' then 'EMPEZAR DE CERO'
      else 'ELIMINAR MI CUENTA'
    end
  ) then raise check_violation; end if;

  if p_mode = 'delete_account' then
    perform public.delete_user_data_internal(u);
    return;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(u, 0));

  delete from public.credit_card_payments where user_id = u;
  delete from public.credit_card_adjustments where user_id = u;
  delete from public.credit_card_statements where user_id = u;
  delete from public.credit_card_events where user_id = u and (p_mode <> 'movements' or operation <> 'configure');
  if p_mode <> 'movements' then
    delete from public.credit_card_configs where user_id = u;
  end if;

  -- Clear assistant chat/operation state that references deleted movements.
  delete from public.assistant_operations where user_id = u;
  delete from public.assistant_messages where user_id = u;
  delete from public.assistant_requests where user_id = u;

  delete from public.transactions where user_id = u;
  delete from public.account_balance_moves where user_id = u;
  delete from public.finance_bundle_batches where user_id = u;
  delete from public.finance_import_batches where user_id = u;

  if p_mode = 'reset' then
    -- Keep user account, legal acceptances, push device registration, and pilot budget usage,
    -- while clearing all financial data, alert inbox items, and assistant memories/embeddings.
    delete from public.assistant_memories where user_id = u;
    delete from public.assistant_embeddings where user_id = u;
    delete from public.alert_inbox where owner_id = u;
    delete from public.fixed_expense_periods where user_id = u;
    delete from public.fixed_expenses where user_id = u;
    delete from public.user_preferences where user_id = u;
    delete from public.savings_goals where user_id = u;
    delete from public.accounts where user_id = u;
    delete from public.categories where user_id = u;
    delete from public.account_methods where user_id = u;
    delete from public.account_template_preferences where user_id = u;
    delete from public.category_default_seeds where user_id = u;
  end if;
end;
$$;

revoke all on function public.reset_own_finance_data(text, text) from public, anon;
grant execute on function public.reset_own_finance_data(text, text) to authenticated;

notify pgrst, 'reload schema';
