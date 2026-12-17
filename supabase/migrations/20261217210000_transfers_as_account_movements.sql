-- Move account balances as atomic expense + income pairs (same currency or cross-currency)
-- and unfold any legacy kind = 'transfer' rows into equivalent expense + income movements.

create table if not exists public.account_balance_moves (
  user_id text not null default (auth.jwt()->>'sub'),
  request_id uuid not null,
  payload_hash text not null,
  expense_id uuid,
  income_id uuid,
  created_at timestamptz not null default now(),
  primary key (user_id, request_id)
);

alter table public.account_balance_moves enable row level security;
revoke all on public.account_balance_moves from public, anon;
grant select, insert on public.account_balance_moves to authenticated;

drop policy if exists account_balance_moves_select on public.account_balance_moves;
create policy account_balance_moves_select on public.account_balance_moves
  for select to authenticated
  using (user_id = (select auth.jwt()->>'sub'));

drop policy if exists account_balance_moves_insert on public.account_balance_moves;
create policy account_balance_moves_insert on public.account_balance_moves
  for insert to authenticated
  with check (user_id = (select auth.jwt()->>'sub'));

create or replace function public.move_account_balance(
  p_request_id uuid,
  p_source_account_id uuid,
  p_target_account_id uuid,
  p_amount numeric,
  p_target_amount numeric default null,
  p_occurred_at timestamptz default now(),
  p_note text default null,
  p_expense_category_id uuid default null,
  p_income_category_id uuid default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user text := auth.jwt()->>'sub';
  v_source record;
  v_target record;
  v_target_amount numeric(20, 2);
  v_note text;
  v_hash text;
  v_prev public.account_balance_moves%rowtype;
  v_exp_cat uuid;
  v_inc_cat uuid;
  v_exp_id uuid;
  v_inc_id uuid;
  v_exp_note text;
  v_inc_note text;
begin
  if v_user is null or btrim(v_user) = '' then
    raise insufficient_privilege using message = 'Authentication required';
  end if;
  if p_request_id is null
    or p_source_account_id is null
    or p_target_account_id is null
    or p_source_account_id = p_target_account_id then
    raise check_violation using message = 'Invalid accounts';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount >= 1000000000000000000 then
    raise check_violation using message = 'Invalid amount';
  end if;
  if p_occurred_at is null or not isfinite(p_occurred_at) then
    raise check_violation using message = 'Invalid date';
  end if;
  v_note := nullif(btrim(p_note), '');
  if length(v_note) > 240 then
    raise check_violation using message = 'Note too long';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user, 0));

  select id, name, currency_code into v_source
    from public.accounts
   where id = p_source_account_id and user_id = v_user
   for key share;
  if not found then
    raise insufficient_privilege using message = 'Source account unavailable';
  end if;

  select id, name, currency_code into v_target
    from public.accounts
   where id = p_target_account_id and user_id = v_user
   for key share;
  if not found then
    raise insufficient_privilege using message = 'Target account unavailable';
  end if;

  if v_source.currency_code = v_target.currency_code then
    if p_target_amount is not null and p_target_amount <> p_amount then
      raise check_violation using message = 'Same-currency target amount mismatch';
    end if;
    v_target_amount := round(p_amount, 2);
  else
    if p_target_amount is null or p_target_amount <= 0 or p_target_amount >= 1000000000000000000 then
      raise check_violation using message = 'Cross-currency move requires target amount';
    end if;
    v_target_amount := round(p_target_amount, 2);
  end if;

  v_hash := encode(
    sha256(
      convert_to(
        jsonb_build_object(
          'source', p_source_account_id,
          'target', p_target_account_id,
          'amount', round(p_amount, 2)::text,
          'target_amount', v_target_amount::text,
          'occurred_at', to_char(p_occurred_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
          'note', v_note,
          'exp_cat', p_expense_category_id,
          'inc_cat', p_income_category_id
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  select * into v_prev
    from public.account_balance_moves
   where user_id = v_user and request_id = p_request_id;
  if found then
    if v_prev.payload_hash <> v_hash then
      raise unique_violation using message = 'Move request conflict';
    end if;
    return jsonb_build_object(
      'expense_id', v_prev.expense_id,
      'income_id', v_prev.income_id,
      'already_saved', true
    );
  end if;

  -- Resolve or create expense category ("Traspaso entre cuentas")
  if p_expense_category_id is not null then
    select id into v_exp_cat
      from public.categories
     where id = p_expense_category_id and user_id = v_user and kind = 'expense'
     for key share;
    if not found then
      raise insufficient_privilege using message = 'Expense category unavailable';
    end if;
  else
    select id into v_exp_cat
      from public.categories
     where user_id = v_user and kind = 'expense' and lower(btrim(name)) = 'traspaso entre cuentas'
     limit 1;
    if not found then
      insert into public.categories (user_id, name, kind, icon, icon_color)
        values (v_user, 'Traspaso entre cuentas', 'expense', 'other', '#5c6f85')
        returning id into v_exp_cat;
    end if;
  end if;

  -- Resolve or create income category ("Traspaso entre cuentas")
  if p_income_category_id is not null then
    select id into v_inc_cat
      from public.categories
     where id = p_income_category_id and user_id = v_user and kind = 'income'
     for key share;
    if not found then
      raise insufficient_privilege using message = 'Income category unavailable';
    end if;
  else
    select id into v_inc_cat
      from public.categories
     where user_id = v_user and kind = 'income' and lower(btrim(name)) = 'traspaso entre cuentas'
     limit 1;
    if not found then
      insert into public.categories (user_id, name, kind, icon, icon_color)
        values (v_user, 'Traspaso entre cuentas', 'income', 'other', '#0d9ec4')
        returning id into v_inc_cat;
    end if;
  end if;

  v_exp_note := left('Traspaso hacia ' || v_target.name || coalesce(' · ' || v_note, ''), 240);
  v_inc_note := left('Traspaso desde ' || v_source.name || coalesce(' · ' || v_note, ''), 240);

  insert into public.transactions (
    user_id, kind, account_id, transfer_account_id, category_id,
    currency_code, amount, occurred_at, note
  ) values (
    v_user, 'expense', p_source_account_id, null, v_exp_cat,
    v_source.currency_code, round(p_amount, 2), p_occurred_at, v_exp_note
  ) returning id into v_exp_id;

  insert into public.transactions (
    user_id, kind, account_id, transfer_account_id, category_id,
    currency_code, amount, occurred_at, note
  ) values (
    v_user, 'income', p_target_account_id, null, v_inc_cat,
    v_target.currency_code, v_target_amount, p_occurred_at, v_inc_note
  ) returning id into v_inc_id;

  insert into public.account_balance_moves (user_id, request_id, payload_hash, expense_id, income_id)
    values (v_user, p_request_id, v_hash, v_exp_id, v_inc_id);

  return jsonb_build_object(
    'expense_id', v_exp_id,
    'income_id', v_inc_id,
    'already_saved', false
  );
end;
$$;

revoke all on function public.move_account_balance(uuid, uuid, uuid, numeric, numeric, timestamptz, text, uuid, uuid) from public, anon;
grant execute on function public.move_account_balance(uuid, uuid, uuid, numeric, numeric, timestamptz, text, uuid, uuid) to authenticated;

-- Ensure reset_own_finance_data also cleans account_balance_moves receipts.
create or replace function public.reset_own_finance_data(p_mode text, p_confirmation text)
returns void language plpgsql security definer set search_path='' as $$
declare u text := auth.jwt()->>'sub';
begin
  if u is null or u = '' then raise insufficient_privilege; end if;
  if p_mode is null or p_mode not in ('movements', 'reset', 'delete_account') then raise check_violation; end if;
  if p_confirmation is distinct from (
    case p_mode
      when 'movements' then 'BORRAR MOVIMIENTOS'
      when 'reset' then 'EMPEZAR DE CERO'
      else 'ELIMINAR MI CUENTA'
    end
  ) then raise check_violation; end if;
  perform pg_advisory_xact_lock(hashtextextended(u, 0));
  delete from public.transactions where user_id = u;
  delete from public.account_balance_moves where user_id = u;
  delete from public.finance_bundle_batches where user_id = u;
  delete from public.finance_import_batches where user_id = u;
  if p_mode <> 'movements' then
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

-- Unfold any legacy kind = 'transfer' rows into equivalent expense + income rows,
-- preserving every account balance and net monthly balance (+X - X = 0).
do $$
declare
  t record;
  v_exp_cat uuid;
  v_inc_cat uuid;
  v_src_name text;
  v_dst_name text;
begin
  for t in
    select id, user_id, account_id, transfer_account_id, currency_code, amount, occurred_at, created_at, note
      from public.transactions
     where kind = 'transfer'
  loop
    select id into v_exp_cat
      from public.categories
     where user_id = t.user_id and kind = 'expense' and lower(btrim(name)) = 'traspaso entre cuentas'
     limit 1;
    if not found then
      insert into public.categories (user_id, name, kind, icon, icon_color)
        values (t.user_id, 'Traspaso entre cuentas', 'expense', 'other', '#5c6f85')
        returning id into v_exp_cat;
    end if;

    select id into v_inc_cat
      from public.categories
     where user_id = t.user_id and kind = 'income' and lower(btrim(name)) = 'traspaso entre cuentas'
     limit 1;
    if not found then
      insert into public.categories (user_id, name, kind, icon, icon_color)
        values (t.user_id, 'Traspaso entre cuentas', 'income', 'other', '#0d9ec4')
        returning id into v_inc_cat;
    end if;

    select name into v_src_name from public.accounts where id = t.account_id and user_id = t.user_id;
    select name into v_dst_name from public.accounts where id = t.transfer_account_id and user_id = t.user_id;

    if t.account_id is not null then
      insert into public.transactions (
        user_id, kind, account_id, transfer_account_id, category_id,
        currency_code, amount, occurred_at, created_at, note
      ) values (
        t.user_id, 'expense', t.account_id, null, v_exp_cat,
        t.currency_code, t.amount, t.occurred_at, t.created_at,
        left('Traspaso hacia ' || coalesce(v_dst_name, 'otra cuenta') || coalesce(' · ' || nullif(btrim(t.note), ''), ''), 240)
      );
    end if;

    if t.transfer_account_id is not null then
      insert into public.transactions (
        user_id, kind, account_id, transfer_account_id, category_id,
        currency_code, amount, occurred_at, created_at, note
      ) values (
        t.user_id, 'income', t.transfer_account_id, null, v_inc_cat,
        t.currency_code, t.amount, t.occurred_at, t.created_at,
        left('Traspaso desde ' || coalesce(v_src_name, 'otra cuenta') || coalesce(' · ' || nullif(btrim(t.note), ''), ''), 240)
      );
    end if;

    delete from public.transactions where id = t.id;
  end loop;
end;
$$;

notify pgrst, 'reload schema';
