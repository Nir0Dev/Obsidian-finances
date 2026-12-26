-- Import credit cards and investments with their own type. Cards are configured in the same transaction.
-- Changes one function only; no existing row is modified.
CREATE OR REPLACE FUNCTION public.import_finance_bundle(p_batch_id uuid, p_rows jsonb, p_accounts jsonb, p_categories jsonb, p_skip_duplicates boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  v_card jsonb;
  v_cards jsonb := '[]';
  v_today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if u is null or u = '' then raise insufficient_privilege; end if;
  if p_batch_id is null
    or jsonb_typeof(p_rows) is distinct from 'array'
    or jsonb_typeof(p_accounts) is distinct from 'array'
    or jsonb_typeof(p_categories) is distinct from 'array' then
    raise check_violation;
  end if;
  if jsonb_array_length(p_rows) > 1000
    or jsonb_array_length(p_rows) + jsonb_array_length(p_accounts) + jsonb_array_length(p_categories) = 0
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
      or v_account_kind not in ('cash', 'bank', 'credit', 'investment', 'wallet', 'other')
      or (v_account_kind = 'credit' and jsonb_typeof(coalesce(a->'card', '{}'::jsonb)) <> 'object')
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
      insert into public.accounts (id, user_id, name, kind, currency_code, opening_balance, icon, icon_color)
        values (target, u, btrim(a->>'name'), v_account_kind, a->>'currency_code', v_opening,
          case when v_account_kind = 'credit' then 'credit-card' end,
          case when v_account_kind = 'credit' then '#7a3fc1' end);
      if v_account_kind = 'credit' then
        v_cards := v_cards || jsonb_build_array(coalesce(a->'card', '{}'::jsonb) || jsonb_build_object(
          'account_id', target, 'name', btrim(a->>'name'), 'currency_code', a->>'currency_code'));
      end if;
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

  -- Configure after loading history: past purchases must not be checked against today's limit.
  for v_card in select value from jsonb_array_elements(v_cards) loop
    perform public.credit_card_command('configure', gen_random_uuid(), jsonb_build_object(
      'account_id', v_card->>'account_id',
      'name', v_card->>'name',
      'currency_code', v_card->>'currency_code',
      'bank', coalesce(v_card->>'bank', ''),
      'network', coalesce(nullif(v_card->>'network', ''), 'other'),
      'last_four', coalesce(v_card->>'last_four', ''),
      'credit_limit', replace(coalesce(v_card->>'credit_limit', ''), ',', '.'),
      'closing_day', coalesce(v_card->>'closing_day', ''),
      'due_day', coalesce(v_card->>'due_day', ''),
      'tracking_from', coalesce(
        nullif(v_card->>'tracking_from', '')::date,
        (select least(min((t.occurred_at at time zone 'America/Argentina/Buenos_Aires')::date), v_today)
           from public.transactions t
          where t.user_id = u
            and (v_card->>'account_id')::uuid in (t.account_id, t.transfer_account_id)),
        v_today
      )
    ));
  end loop;

  insert into public.finance_bundle_batches values (u, p_batch_id, h, n);
  return jsonb_build_object('count', n, 'already_saved', false);
end;
$function$

;

notify pgrst, 'reload schema';
