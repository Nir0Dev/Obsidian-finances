-- Fase 4B: preparar localmente. Requiere revisión y autorización antes de aplicar al remoto.
create table public.finance_import_batches (
  user_id text not null default (auth.jwt()->>'sub'),
  id uuid not null,
  payload_hash text not null,
  movement_count integer not null check (movement_count between 1 and 1000),
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.finance_import_batches enable row level security;
revoke all on public.finance_import_batches from public, anon;
grant select, insert on public.finance_import_batches to authenticated;
create policy import_batches_select on public.finance_import_batches for select to authenticated
  using (user_id = (select auth.jwt()->>'sub'));
create policy import_batches_insert on public.finance_import_batches for insert to authenticated
  with check (user_id = (select auth.jwt()->>'sub'));

create function public.import_finance_movements(p_batch_id uuid, p_rows jsonb, p_allow_duplicates boolean default false)
returns jsonb language plpgsql security invoker set search_path = '' as $$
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
  if v_user is null or v_user = '' then raise insufficient_privilege using message = 'Authentication required'; end if;
  if p_batch_id is null or jsonb_typeof(p_rows) is distinct from 'array' then raise check_violation using message = 'Invalid import batch'; end if;
  if jsonb_array_length(p_rows) not between 1 and 1000 or octet_length(p_rows::text) > 2000000 then
    raise check_violation using message = 'Import limit exceeded';
  end if;
  -- Serialize imports for the same user; the same batch never produces a second insert.
  perform pg_advisory_xact_lock(hashtextextended(v_user, 0));
  v_hash := encode(sha256(convert_to(p_rows::text, 'UTF8')), 'hex');
  select * into v_previous from public.finance_import_batches where user_id = v_user and id = p_batch_id;
  if found then
    if v_previous.payload_hash <> v_hash then raise unique_violation using message = 'Batch content changed'; end if;
    return jsonb_build_object('count', v_previous.movement_count, 'already_saved', true);
  end if;

  for r in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(r) is distinct from 'object' or (r->>'amount') is null
      or (r->>'amount') !~ '^(0|[1-9][0-9]{0,17})(\.[0-9]{1,2})?$' then
      raise check_violation using message = 'Invalid movement';
    end if;
    v_source := (r->>'account_id')::uuid;
    v_target := nullif(r->>'transfer_account_id', '')::uuid;
    v_category := nullif(r->>'category_id', '')::uuid;
    v_kind := r->>'kind';
    v_currency := r->>'currency_code';
    v_amount := (r->>'amount')::numeric;
    v_date := (r->>'occurred_at')::timestamptz;
    v_note := nullif(btrim(r->>'note'), '');
    if v_amount <= 0 or v_amount >= 1000000000000000000 or v_kind is null or v_kind not in ('income','expense','transfer')
      or v_currency is null or v_currency not in ('ARS','USD') or v_date is null or not isfinite(v_date)
      or length(v_note) > 240 then raise check_violation using message = 'Invalid movement fields'; end if;
    perform 1 from public.accounts where id = v_source and user_id = v_user and currency_code = v_currency for key share;
    if not found then raise insufficient_privilege using message = 'Source account unavailable'; end if;
    if v_kind = 'transfer' then
      if v_target is null or v_target = v_source or v_category is not null then raise check_violation using message = 'Invalid transfer'; end if;
      perform 1 from public.accounts where id = v_target and user_id = v_user and currency_code = v_currency for key share;
      if not found then raise insufficient_privilege using message = 'Target account unavailable'; end if;
    else
      if v_target is not null or v_category is null then raise check_violation using message = 'Invalid category'; end if;
      perform 1 from public.categories where id = v_category and user_id = v_user and kind = v_kind for key share;
      if not found then raise insufficient_privilege using message = 'Category unavailable'; end if;
    end if;
    -- Date, money, references and description match the preview duplicate definition.
    if not coalesce(p_allow_duplicates, false) and exists (
      select 1 from public.transactions t where t.user_id = v_user and t.kind = v_kind
        and t.account_id = v_source and t.transfer_account_id is not distinct from v_target
        and t.category_id is not distinct from v_category and t.currency_code = v_currency and t.amount = v_amount
        and (t.occurred_at at time zone 'America/Argentina/Buenos_Aires')::date = (v_date at time zone 'America/Argentina/Buenos_Aires')::date
        and nullif(btrim(t.note), '') is not distinct from v_note
    ) then raise unique_violation using message = 'Possible duplicate requires confirmation'; end if;
    insert into public.transactions(user_id, kind, account_id, transfer_account_id, category_id, currency_code, amount, occurred_at, note)
      values(v_user, v_kind, v_source, v_target, v_category, v_currency, v_amount, v_date, v_note);
  end loop;
  insert into public.finance_import_batches(user_id, id, payload_hash, movement_count)
    values(v_user, p_batch_id, v_hash, jsonb_array_length(p_rows));
  return jsonb_build_object('count', jsonb_array_length(p_rows), 'already_saved', false);
end;
$$;
revoke all on function public.import_finance_movements(uuid, jsonb, boolean) from public, anon;
grant execute on function public.import_finance_movements(uuid, jsonb, boolean) to authenticated;
