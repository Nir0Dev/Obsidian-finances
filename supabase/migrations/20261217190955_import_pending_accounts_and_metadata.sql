-- Align import_finance_movements and import_finance_bundle with transactions_shape:
-- 1) Allow account_id and/or transfer_account_id to be NULL so rows with empty/unknown
--    payment methods import cleanly and can be assigned later from /dashboard/alerts.
-- 2) Accept real account kind and opening_balance in import_finance_bundle (e.g. from
--    Sandía Cuentas sheet) and optional valid icon/icon_color on imported categories.

create or replace function public.import_finance_movements(
  p_batch_id uuid,
  p_rows jsonb,
  p_allow_duplicates boolean default false
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user text := auth.jwt()->>'sub';
  v_hash text;
  v_previous public.finance_import_batches%rowtype;
  r jsonb;
  v_source uuid;
  v_target uuid;
  v_category uuid;
  v_kind text;
  v_currency text;
  v_amount numeric;
  v_date timestamptz;
  v_note text;
begin
  if v_user is null or v_user = '' then
    raise insufficient_privilege using message = 'Authentication required';
  end if;
  if p_batch_id is null or jsonb_typeof(p_rows) is distinct from 'array' then
    raise check_violation using message = 'Invalid import batch';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 1000 or octet_length(p_rows::text) > 2000000 then
    raise check_violation using message = 'Import limit exceeded';
  end if;

  -- Serialize imports for the same user; the same batch never produces a second insert.
  perform pg_advisory_xact_lock(hashtextextended(v_user, 0));
  v_hash := encode(sha256(convert_to(p_rows::text, 'UTF8')), 'hex');
  select * into v_previous
    from public.finance_import_batches
   where user_id = v_user and id = p_batch_id;
  if found then
    if v_previous.payload_hash <> v_hash then
      raise unique_violation using message = 'Batch content changed';
    end if;
    return jsonb_build_object('count', v_previous.movement_count, 'already_saved', true);
  end if;

  for r in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(r) is distinct from 'object'
      or (r->>'amount') is null
      or (r->>'amount') !~ '^(0|[1-9][0-9]{0,17})(\.[0-9]{1,2})?$' then
      raise check_violation using message = 'Invalid movement';
    end if;

    v_source := nullif(btrim(r->>'account_id'), '')::uuid;
    v_target := nullif(btrim(r->>'transfer_account_id'), '')::uuid;
    v_category := nullif(btrim(r->>'category_id'), '')::uuid;
    v_kind := r->>'kind';
    v_currency := r->>'currency_code';
    v_amount := (r->>'amount')::numeric;
    v_date := (r->>'occurred_at')::timestamptz;
    v_note := nullif(btrim(r->>'note'), '');

    if v_amount <= 0 or v_amount >= 1000000000000000000
      or v_kind is null or v_kind not in ('income', 'expense', 'transfer')
      or v_currency is null or v_currency not in ('ARS', 'USD')
      or v_date is null or not isfinite(v_date)
      or length(v_note) > 240 then
      raise check_violation using message = 'Invalid movement fields';
    end if;

    if v_source is not null then
      perform 1
        from public.accounts
       where id = v_source and user_id = v_user and currency_code = v_currency
       for key share;
      if not found then
        raise insufficient_privilege using message = 'Source account unavailable';
      end if;
    end if;

    if v_kind = 'transfer' then
      if v_category is not null
        or (v_source is not null and v_target is not null and v_target = v_source) then
        raise check_violation using message = 'Invalid transfer';
      end if;
      if v_target is not null then
        perform 1
          from public.accounts
         where id = v_target and user_id = v_user and currency_code = v_currency
         for key share;
        if not found then
          raise insufficient_privilege using message = 'Target account unavailable';
        end if;
      end if;
    else
      if v_target is not null or v_category is null then
        raise check_violation using message = 'Invalid category';
      end if;
      perform 1
        from public.categories
       where id = v_category and user_id = v_user and kind = v_kind
       for key share;
      if not found then
        raise insufficient_privilege using message = 'Category unavailable';
      end if;
    end if;

    -- Date, money, references and description match the preview duplicate definition.
    if not coalesce(p_allow_duplicates, false) and exists (
      select 1
        from public.transactions t
       where t.user_id = v_user
         and t.kind = v_kind
         and t.account_id is not distinct from v_source
         and t.transfer_account_id is not distinct from v_target
         and t.category_id is not distinct from v_category
         and t.currency_code = v_currency
         and t.amount = v_amount
         and (t.occurred_at at time zone 'America/Argentina/Buenos_Aires')::date =
             (v_date at time zone 'America/Argentina/Buenos_Aires')::date
         and nullif(btrim(t.note), '') is not distinct from v_note
    ) then
      raise unique_violation using message = 'Possible duplicate requires confirmation';
    end if;

    insert into public.transactions (
      user_id, kind, account_id, transfer_account_id, category_id,
      currency_code, amount, occurred_at, note
    ) values (
      v_user, v_kind, v_source, v_target, v_category,
      v_currency, v_amount, v_date, v_note
    );
  end loop;

  insert into public.finance_import_batches (user_id, id, payload_hash, movement_count)
    values (v_user, p_batch_id, v_hash, jsonb_array_length(p_rows));
  return jsonb_build_object('count', jsonb_array_length(p_rows), 'already_saved', false);
end;
$$;

revoke all on function public.import_finance_movements(uuid, jsonb, boolean) from public, anon;
grant execute on function public.import_finance_movements(uuid, jsonb, boolean) to authenticated;

create or replace function public.import_finance_bundle(
  p_batch_id uuid,
  p_rows jsonb,
  p_accounts jsonb,
  p_categories jsonb,
  p_skip_duplicates boolean default true
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  u text := auth.jwt()->>'sub';
  h text;
  previous public.finance_bundle_batches%rowtype;
  r jsonb;
  a jsonb;
  c jsonb;
  target uuid;
  ids jsonb := '{}';
  prepared jsonb := '[]';
  m jsonb;
  duplicate_found boolean;
  n integer;
  v_account_kind text;
  v_opening_text text;
  v_opening numeric(20, 2);
  v_cat_icon text;
  v_cat_color text;
  v_src_text text;
  v_dst_text text;
  v_cat_text text;
begin
  if u is null or u = '' then raise insufficient_privilege; end if;
  if p_batch_id is null
    or jsonb_typeof(p_rows) is distinct from 'array'
    or jsonb_typeof(p_accounts) is distinct from 'array'
    or jsonb_typeof(p_categories) is distinct from 'array' then
    raise check_violation;
  end if;
  if jsonb_array_length(p_rows) not between 1 and 1000
    or jsonb_array_length(p_accounts) > 2000
    or jsonb_array_length(p_categories) > 1000
    or octet_length(jsonb_build_array(p_rows, p_accounts, p_categories)::text) > 3000000 then
    raise check_violation;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(u, 0));
  h := encode(sha256(convert_to(jsonb_build_array(p_rows, p_accounts, p_categories, p_skip_duplicates)::text, 'UTF8')), 'hex');
  select * into previous from public.finance_bundle_batches where user_id = u and id = p_batch_id;
  if found then
    if previous.payload_hash <> h then
      raise unique_violation using message = 'Batch content changed';
    end if;
    return jsonb_build_object('count', previous.movement_count, 'already_saved', true);
  end if;

  for a in select value from jsonb_array_elements(p_accounts) loop
    v_account_kind := coalesce(nullif(btrim(a->>'kind'), ''), 'other');
    v_opening_text := coalesce(nullif(btrim(a->>'opening_balance'), ''), '0');
    if a->>'name' is null or length(btrim(a->>'name')) not between 1 and 120
      or a->>'currency_code' is null or a->>'currency_code' not in ('ARS', 'USD')
      or v_account_kind not in ('cash', 'bank', 'wallet', 'other')
      or (a->>'id') is null
      or v_opening_text !~ '^-?(0|[1-9][0-9]{0,17})(\.[0-9]{1,2})?$' then
      raise check_violation;
    end if;
    v_opening := v_opening_text::numeric;
    if v_opening <= -1000000000000000000 or v_opening >= 1000000000000000000 then
      raise check_violation;
    end if;
    if exists(select 1 from public.accounts where id = (a->>'id')::uuid) then
      raise check_violation;
    end if;
    if (
      select count(*)
        from public.accounts
       where user_id = u
         and lower(btrim(name)) = lower(btrim(a->>'name'))
         and currency_code = a->>'currency_code'
    ) > 1 then
      raise check_violation;
    end if;
    select id into target
      from public.accounts
     where user_id = u
       and lower(btrim(name)) = lower(btrim(a->>'name'))
       and currency_code = a->>'currency_code';
    if not found then
      target := (a->>'id')::uuid;
      insert into public.accounts (id, user_id, name, kind, currency_code, opening_balance)
        values (target, u, btrim(a->>'name'), v_account_kind, a->>'currency_code', v_opening);
    end if;
    ids := ids || jsonb_build_object(a->>'id', target);
  end loop;

  for c in select value from jsonb_array_elements(p_categories) loop
    v_cat_icon := nullif(btrim(c->>'icon'), '');
    v_cat_color := nullif(btrim(c->>'icon_color'), '');
    if c->>'name' is null or length(btrim(c->>'name')) not between 1 and 120
      or c->>'kind' is null or c->>'kind' not in ('income', 'expense')
      or c->>'id' is null then
      raise check_violation;
    end if;
    if v_cat_icon is not null and not public.valid_finance_icon(v_cat_icon) then
      raise check_violation;
    end if;
    if v_cat_color is not null and not public.valid_finance_icon_color(v_cat_color) then
      raise check_violation;
    end if;
    if exists(select 1 from public.categories where id = (c->>'id')::uuid) then
      raise check_violation;
    end if;
    if (
      select count(*)
        from public.categories
       where user_id = u
         and lower(btrim(name)) = lower(btrim(c->>'name'))
         and kind = c->>'kind'
    ) > 1 then
      raise check_violation;
    end if;
    select id into target
      from public.categories
     where user_id = u
       and lower(btrim(name)) = lower(btrim(c->>'name'))
       and kind = c->>'kind';
    if not found then
      target := (c->>'id')::uuid;
      insert into public.categories (id, user_id, name, kind, icon, icon_color)
        values (target, u, btrim(c->>'name'), c->>'kind', v_cat_icon, v_cat_color);
    end if;
    ids := ids || jsonb_build_object(c->>'id', target);
  end loop;

  for r in select value from jsonb_array_elements(p_rows) loop
    if r->>'date' is null or r->>'date' !~ '^\d{4}-\d{2}-\d{2}$' then
      raise check_violation;
    end if;
    v_src_text := nullif(btrim(coalesce(ids->>(r->>'account'), r->>'account')), '');
    v_dst_text := nullif(btrim(coalesce(ids->>(r->>'destination'), r->>'destination')), '');
    v_cat_text := nullif(btrim(coalesce(ids->>(r->>'category'), r->>'category')), '');
    m := jsonb_build_object(
      'kind', r->>'kind',
      'account_id', v_src_text,
      'transfer_account_id', v_dst_text,
      'category_id', v_cat_text,
      'currency_code', r->>'currency',
      'amount', r->>'amount',
      'occurred_at', (r->>'date') || 'T12:00:00-03:00',
      'note', nullif(btrim(r->>'description'), '')
    );

    -- Validate account ownership whenever an account endpoint is provided.
    if v_src_text is not null and not exists(
      select 1 from public.accounts
       where user_id = u and id = v_src_text::uuid and currency_code = m->>'currency_code'
    ) then
      raise insufficient_privilege;
    end if;
    if v_dst_text is not null and not exists(
      select 1 from public.accounts
       where user_id = u and id = v_dst_text::uuid and currency_code = m->>'currency_code'
    ) then
      raise insufficient_privilege;
    end if;

    select exists(
      select 1
        from public.transactions t
       where t.user_id = u
         and t.kind = m->>'kind'
         and t.account_id is not distinct from v_src_text::uuid
         and t.transfer_account_id is not distinct from v_dst_text::uuid
         and t.category_id is not distinct from v_cat_text::uuid
         and t.currency_code = m->>'currency_code'
         and t.amount = (m->>'amount')::numeric
         and (t.occurred_at at time zone 'America/Argentina/Buenos_Aires')::date = (r->>'date')::date
         and nullif(btrim(t.note), '') is not distinct from (m->>'note')
    ) into duplicate_found;

    if coalesce(p_skip_duplicates, true) and (duplicate_found or prepared @> jsonb_build_array(m)) then
      continue;
    end if;
    prepared := prepared || jsonb_build_array(m);
  end loop;

  n := jsonb_array_length(prepared);
  if n > 0 then
    perform public.import_finance_movements(p_batch_id, prepared, true);
  end if;
  insert into public.finance_bundle_batches values (u, p_batch_id, h, n);
  return jsonb_build_object('count', n, 'already_saved', false);
end;
$$;

revoke all on function public.import_finance_bundle(uuid, jsonb, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.import_finance_bundle(uuid, jsonb, jsonb, jsonb, boolean) to authenticated;

notify pgrst, 'reload schema';
