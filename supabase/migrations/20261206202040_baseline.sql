-- Obsidian Finances | public schema through 20261206202040
-- For empty Supabase projects only. Do not replay on the existing database.
-- Rebuilt from the ten tracked migrations and public schema metadata. No user data.

create function public.valid_finance_icon(p_icon text) returns boolean
language sql immutable strict set search_path = '' as $$
  select p_icon in (
    'cash','bank','wallet','other','food','debt','education','entertainment',
    'tax','clothing','health','utilities','groceries','subscriptions','transport','travel',
    'housing','investment','business','salary','income','expense','coffee','pizza',
    'beer','shopping-bag','bus','bike','fuel','plane','building-2','wifi',
    'phone','wrench','hammer','stethoscope','dumbbell','baby','paw-print','dog',
    'gamepad-2','music','film','ticket','book-open','diploma','laptop','trending-up',
    'candlestick-chart','bitcoin','coins','gem','vault','package','piggy-bank','credit-card',
    'moneybag','landmark','gift','sparkles','scissors','sun','umbrella','circle-plus',
    'circle-ellipsis','wine','delivery','ice-cream-cone','car-front','train-front','hotel','key',
    'lamp','flower','flame','droplet','tv','pill','tooth','football',
    'cat','party-popper','hand-coins','percent'
  );
$$;
create function public.valid_finance_icon_color(p_color text) returns boolean
language sql immutable strict set search_path = '' as $$
  select p_color in (
    '#c0392b','#e34948','#eb6834','#9c6a3c','#eda100','#c98500','#6f9a1c','#008300',
    '#1baf7a','#0f9b8e','#127a74','#0d9ec4','#1565a8','#3987e5','#2a78d6','#4a3aa7',
    '#9085e9','#7a3fc1','#b7338e','#d55181','#e87ba4','#5c6f85','#898781','#52514e'
  );
$$;
revoke all on function public.valid_finance_icon(text), public.valid_finance_icon_color(text) from public, anon;
grant execute on function public.valid_finance_icon(text), public.valid_finance_icon_color(text) to authenticated;

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id text not null default (auth.jwt()->>'sub'),
  name text not null check (length(btrim(name)) > 0),
  kind text not null check (kind in ('cash', 'bank', 'wallet', 'other', 'credit', 'investment')),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  opening_balance numeric(20, 2) not null default 0
    check (opening_balance > -1000000000000000000 and opening_balance < 1000000000000000000),
  created_at timestamptz not null default now(),
  unique (user_id, id, currency_code)
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id text not null default (auth.jwt()->>'sub'),
  name text not null check (length(btrim(name)) > 0),
  kind text not null check (kind in ('income', 'expense')),
  created_at timestamptz not null default now(),
  icon text check (icon is null or public.valid_finance_icon(icon)),
  icon_color text check (icon_color is null or public.valid_finance_icon_color(icon_color)),
  unique (user_id, id, kind),
  unique (user_id, kind, name)
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id text not null default (auth.jwt()->>'sub'),
  kind text not null check (kind in ('income', 'expense', 'transfer')),
  amount numeric(20, 2) not null check (amount > 0 and amount < 1000000000000000000),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  account_id uuid,
  transfer_account_id uuid,
  category_id uuid,
  note text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint transactions_shape check (
    (kind = 'transfer' and category_id is null and (account_id is null or transfer_account_id is null or transfer_account_id <> account_id))
    or (kind in ('income', 'expense') and category_id is not null and transfer_account_id is null)
  ),
  constraint transactions_source_account_fkey foreign key (user_id, account_id, currency_code)
    references public.accounts (user_id, id, currency_code) on delete set null (account_id),
  constraint transactions_target_account_fkey foreign key (user_id, transfer_account_id, currency_code)
    references public.accounts (user_id, id, currency_code) on delete set null (transfer_account_id),
  constraint transactions_category_fkey foreign key (user_id, category_id, kind)
    references public.categories (user_id, id, kind) on delete restrict deferrable initially immediate
);

create index accounts_user_id_idx on public.accounts (user_id);
create index categories_user_id_idx on public.categories (user_id);
create index transactions_user_occurred_idx on public.transactions (user_id, occurred_at desc);
create index transactions_source_account_idx on public.transactions (user_id, account_id);
create index transactions_target_account_idx on public.transactions (user_id, transfer_account_id)
  where transfer_account_id is not null;
create index transactions_category_idx on public.transactions (user_id, category_id)
  where category_id is not null;

create index transactions_unassigned_idx on public.transactions(user_id,occurred_at desc)
 where account_id is null or (kind='transfer' and transfer_account_id is null);

alter table public.accounts enable row level security;
alter table public.categories enable row level security;
alter table public.transactions enable row level security;

revoke all on public.accounts, public.categories, public.transactions from public, anon;
grant select, insert, update, delete on public.accounts, public.categories, public.transactions to authenticated;

create policy accounts_select on public.accounts for select to authenticated
  using (user_id = (select auth.jwt()->>'sub'));
create policy accounts_insert on public.accounts for insert to authenticated
  with check (user_id = (select auth.jwt()->>'sub'));
create policy accounts_update on public.accounts for update to authenticated
  using (user_id = (select auth.jwt()->>'sub'))
  with check (user_id = (select auth.jwt()->>'sub'));
create policy accounts_delete on public.accounts for delete to authenticated
  using (user_id = (select auth.jwt()->>'sub'));

create policy categories_select on public.categories for select to authenticated
  using (user_id = (select auth.jwt()->>'sub'));
create policy categories_insert on public.categories for insert to authenticated
  with check (user_id = (select auth.jwt()->>'sub'));
create policy categories_update on public.categories for update to authenticated
  using (user_id = (select auth.jwt()->>'sub'))
  with check (user_id = (select auth.jwt()->>'sub'));
create policy categories_delete on public.categories for delete to authenticated
  using (user_id = (select auth.jwt()->>'sub'));

create policy transactions_select on public.transactions for select to authenticated
  using (user_id = (select auth.jwt()->>'sub'));
create policy transactions_insert on public.transactions for insert to authenticated
  with check (user_id = (select auth.jwt()->>'sub'));
create policy transactions_update on public.transactions for update to authenticated
  using (user_id = (select auth.jwt()->>'sub'))
  with check (user_id = (select auth.jwt()->>'sub'));
create policy transactions_delete on public.transactions for delete to authenticated
  using (user_id = (select auth.jwt()->>'sub'));

create function public.clear_account_movements(
  p_account_id uuid,
  p_confirmation text
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id text := auth.jwt()->>'sub';
  v_deleted integer;
begin
  if v_user_id is null then
    raise exception 'Sesión no válida' using errcode = '42501';
  end if;

  if p_confirmation is distinct from 'VACIAR' then
    raise exception 'Confirmación incorrecta' using errcode = 'P0001';
  end if;

  perform 1
    from public.accounts
   where id = p_account_id
     and user_id = v_user_id
   for update;

  if not found then
    raise exception 'Cuenta no encontrada' using errcode = 'P0002';
  end if;

  delete from public.transactions
   where user_id = v_user_id
     and (
       account_id = p_account_id
       or transfer_account_id = p_account_id
     );

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke execute on function public.clear_account_movements(uuid, text)
  from public, anon;

grant execute on function public.clear_account_movements(uuid, text)
  to authenticated;

-- Inicialización única por usuario. No cambia categorías ni cuentas existentes.
create table public.category_default_seeds (
  user_id text primary key default (auth.jwt()->>'sub'),
  seeded_at timestamptz not null default now()
);

alter table public.category_default_seeds enable row level security;
revoke all on public.category_default_seeds from public, anon;
grant select, insert on public.category_default_seeds to authenticated;

create policy category_default_seeds_select on public.category_default_seeds
  for select to authenticated
  using (user_id = (select auth.jwt()->>'sub'));
create policy category_default_seeds_insert on public.category_default_seeds
  for insert to authenticated
  with check (user_id = (select auth.jwt()->>'sub'));

create function public.ensure_default_categories()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  clerk_user_id text := auth.jwt()->>'sub';
  inserted_count integer;
begin
  if clerk_user_id is null or clerk_user_id = '' then
    raise exception 'Authenticated Clerk identity required' using errcode = '42501';
  end if;

  insert into public.category_default_seeds (user_id)
  values (clerk_user_id)
  on conflict do nothing;
  if not found then return 0; end if;

  insert into public.categories (user_id, kind, name)
  select clerk_user_id, preset.kind, preset.name
  from (values
    ('expense', 'Comida y bebida'),
    ('expense', 'Deudas'),
    ('expense', 'Educación'),
    ('expense', 'Entretenimiento'),
    ('expense', 'Impuestos'),
    ('expense', 'Otros gastos'),
    ('expense', 'Ropa'),
    ('expense', 'Salud'),
    ('expense', 'Servicios'),
    ('expense', 'Supermercado'),
    ('expense', 'Suscripciones'),
    ('expense', 'Transporte'),
    ('expense', 'Viajes'),
    ('expense', 'Vivienda'),
    ('income', 'Inversiones'),
    ('income', 'Negocios'),
    ('income', 'Otros ingresos'),
    ('income', 'Sueldo')
  ) as preset(kind, name)
  where not exists (
    select 1 from public.categories as existing
    where existing.user_id = clerk_user_id
      and existing.kind = preset.kind
      and lower(btrim(existing.name)) = lower(preset.name)
  )
  on conflict (user_id, kind, name) do nothing;

  get diagnostics inserted_count = row_count;
  return inserted_count;
end;
$$;

revoke all on function public.ensure_default_categories() from public, anon;
grant execute on function public.ensure_default_categories() to authenticated;
notify pgrst, 'reload schema';

create table public.account_template_preferences (
  user_id text not null default (auth.jwt()->>'sub'),
  kind text not null check (kind in ('cash','bank','wallet','other')),
  name text not null check (length(btrim(name)) between 1 and 120),
  icon text not null check (public.valid_finance_icon(icon)),
  icon_color text not null check (public.valid_finance_icon_color(icon_color)),
  primary key (user_id, kind)
);
alter table public.account_template_preferences enable row level security;
revoke all on public.account_template_preferences from public, anon;
grant select, insert, update on public.account_template_preferences to authenticated;
create policy account_template_preferences_select on public.account_template_preferences
  for select to authenticated using (user_id = (select auth.jwt()->>'sub'));
create policy account_template_preferences_insert on public.account_template_preferences
  for insert to authenticated with check (user_id = (select auth.jwt()->>'sub'));
create policy account_template_preferences_update on public.account_template_preferences
  for update to authenticated using (user_id = (select auth.jwt()->>'sub'))
  with check (user_id = (select auth.jwt()->>'sub'));

create function public.update_category_with_movements(
  p_category_id uuid, p_name text, p_kind text, p_icon text,
  p_icon_color text, p_confirm_type_change boolean
) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  owner_id text := auth.jwt()->>'sub';
  old_kind text;
  changed_count integer := 0;
begin
  if owner_id is null or owner_id = '' then
    raise exception 'Authenticated Clerk identity required' using errcode = '42501';
  end if;
  if p_name is null or length(btrim(p_name)) not between 1 and 120
     or p_kind is null or p_kind not in ('income','expense')
     or p_icon is null or not public.valid_finance_icon(p_icon)
     or p_icon_color is null or not public.valid_finance_icon_color(p_icon_color) then
    raise exception 'Invalid category input' using errcode = '22023';
  end if;

  select kind into old_kind from public.categories
  where id = p_category_id and user_id = owner_id for update;
  if not found then raise exception 'Category not found' using errcode = 'P0002'; end if;

  if old_kind <> p_kind then
    if p_confirm_type_change is not true then
      raise exception 'Type change requires confirmation' using errcode = 'P0001';
    end if;
    set constraints public.transactions_category_fkey deferred;
  end if;

  update public.categories set name = btrim(p_name), kind = p_kind,
    icon = p_icon, icon_color = p_icon_color
  where id = p_category_id and user_id = owner_id;

  if old_kind <> p_kind then
    update public.transactions set kind = p_kind
    where user_id = owner_id and category_id = p_category_id and kind = old_kind;
    get diagnostics changed_count = row_count;
  end if;
  return changed_count;
end;
$$;
revoke all on function public.update_category_with_movements(uuid,text,text,text,text,boolean) from public, anon;
grant execute on function public.update_category_with_movements(uuid,text,text,text,text,boolean) to authenticated;
notify pgrst, 'reload schema';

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

create table public.finance_bundle_batches (
 user_id text not null default (auth.jwt()->>'sub'), id uuid not null,
 payload_hash text not null, movement_count integer not null check (movement_count between 0 and 1000),
 primary key(user_id,id)
);
alter table public.finance_bundle_batches enable row level security;
revoke all on public.finance_bundle_batches from public, anon;
grant select, insert on public.finance_bundle_batches to authenticated;
create policy bundle_select on public.finance_bundle_batches for select to authenticated using (user_id=(select auth.jwt()->>'sub'));
create policy bundle_insert on public.finance_bundle_batches for insert to authenticated with check (user_id=(select auth.jwt()->>'sub'));

create function public.import_finance_bundle(p_batch_id uuid, p_rows jsonb, p_accounts jsonb, p_categories jsonb, p_skip_duplicates boolean default true)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 u text := auth.jwt()->>'sub'; h text; previous public.finance_bundle_batches%rowtype;
 r jsonb; a jsonb; c jsonb; target uuid; ids jsonb := '{}'; prepared jsonb := '[]';
 m jsonb; duplicate_found boolean; n integer;
begin
 if u is null or u='' then raise insufficient_privilege; end if;
 if p_batch_id is null or jsonb_typeof(p_rows) is distinct from 'array'
 or jsonb_typeof(p_accounts) is distinct from 'array' or jsonb_typeof(p_categories) is distinct from 'array' then raise check_violation; end if;
 if jsonb_array_length(p_rows) not between 1 and 1000 or jsonb_array_length(p_accounts)>2000
 or jsonb_array_length(p_categories)>1000 or octet_length(jsonb_build_array(p_rows,p_accounts,p_categories)::text)>3000000 then raise check_violation; end if;
 perform pg_advisory_xact_lock(hashtextextended(u,0));
 h := encode(sha256(convert_to(jsonb_build_array(p_rows,p_accounts,p_categories,p_skip_duplicates)::text,'UTF8')),'hex');
 select * into previous from public.finance_bundle_batches where user_id=u and id=p_batch_id;
 if found then
   if previous.payload_hash<>h then raise unique_violation using message='Batch content changed'; end if;
   return jsonb_build_object('count',previous.movement_count,'already_saved',true);
 end if;
 for a in select value from jsonb_array_elements(p_accounts) loop
   if length(btrim(a->>'name')) not between 1 and 120 or a->>'name' is null
   or a->>'currency_code' is null or a->>'currency_code' not in ('ARS','USD')
   or a->>'kind' is distinct from 'other' or (a->>'id') is null then raise check_violation; end if;
   if exists(select 1 from public.accounts where id=(a->>'id')::uuid) then raise check_violation; end if;
   if (select count(*) from public.accounts where user_id=u and lower(btrim(name))=lower(btrim(a->>'name')) and currency_code=a->>'currency_code')>1 then raise check_violation; end if;
   select id into target from public.accounts where user_id=u and lower(btrim(name))=lower(btrim(a->>'name')) and currency_code=a->>'currency_code';
   if not found then
     target := (a->>'id')::uuid;
     insert into public.accounts(id,user_id,name,kind,currency_code,opening_balance) values(target,u,btrim(a->>'name'),'other',a->>'currency_code',0);
   end if;
   ids := ids || jsonb_build_object(a->>'id',target);
 end loop;
 for c in select value from jsonb_array_elements(p_categories) loop
   if c->>'name' is null or length(btrim(c->>'name')) not between 1 and 120
   or c->>'kind' is null or c->>'kind' not in ('income','expense') or c->>'id' is null then raise check_violation; end if;
   if exists(select 1 from public.categories where id=(c->>'id')::uuid) then raise check_violation; end if;
   if (select count(*) from public.categories where user_id=u and lower(btrim(name))=lower(btrim(c->>'name')) and kind=c->>'kind')>1 then raise check_violation; end if;
   select id into target from public.categories where user_id=u and lower(btrim(name))=lower(btrim(c->>'name')) and kind=c->>'kind';
   if not found then
     target := (c->>'id')::uuid;
     insert into public.categories(id,user_id,name,kind) values(target,u,btrim(c->>'name'),c->>'kind');
   end if;
   ids := ids || jsonb_build_object(c->>'id',target);
 end loop;
 for r in select value from jsonb_array_elements(p_rows) loop
   if r->>'date' !~ '^\d{4}-\d{2}-\d{2}$' or r->>'date' is null then raise check_violation; end if;
   m := jsonb_build_object('kind',r->>'kind','account_id',coalesce(ids->> (r->>'account'),r->>'account'),
     'transfer_account_id',nullif(coalesce(ids->>(r->>'destination'),r->>'destination'),''),
     'category_id',nullif(coalesce(ids->>(r->>'category'),r->>'category'),''),
     'currency_code',r->>'currency','amount',r->>'amount','occurred_at',(r->>'date')||'T12:00:00-03:00',
     'note',nullif(btrim(r->>'description'),''));
   -- Validate references and fields even if the row might be skipped as a duplicate.
   if not exists(select 1 from public.accounts where user_id=u and id=(m->>'account_id')::uuid and currency_code=m->>'currency_code') then raise insufficient_privilege; end if;
   select exists(select 1 from public.transactions t where t.user_id=u and t.kind=m->>'kind'
     and t.account_id=(m->>'account_id')::uuid and t.transfer_account_id is not distinct from (m->>'transfer_account_id')::uuid
     and t.category_id is not distinct from (m->>'category_id')::uuid and t.currency_code=m->>'currency_code'
     and t.amount=(m->>'amount')::numeric and (t.occurred_at at time zone 'America/Argentina/Buenos_Aires')::date=(r->>'date')::date
     and nullif(btrim(t.note),'') is not distinct from (m->>'note')) into duplicate_found;
   if coalesce(p_skip_duplicates,true) and (duplicate_found or prepared @> jsonb_build_array(m)) then continue; end if;
   prepared := prepared || jsonb_build_array(m);
 end loop;
 n := jsonb_array_length(prepared);
 if n>0 then perform public.import_finance_movements(p_batch_id,prepared,true); end if;
 insert into public.finance_bundle_batches values(u,p_batch_id,h,n);
 return jsonb_build_object('count',n,'already_saved',false);
end;
$$;
revoke all on function public.import_finance_bundle(uuid,jsonb,jsonb,jsonb,boolean) from public,anon;
grant execute on function public.import_finance_bundle(uuid,jsonb,jsonb,jsonb,boolean) to authenticated;

-- Explicit destructive RPC. Ownership comes only from the verified session.
-- SECURITY DEFINER permits deletion of internal receipts without granting table DELETE to clients.
create function public.reset_own_finance_data(p_mode text, p_confirmation text)
returns void language plpgsql security definer set search_path='' as $$
declare u text := auth.jwt()->>'sub';
begin
 if u is null or u='' then raise insufficient_privilege; end if;
 if p_mode is null or p_mode not in ('movements','reset','delete_account') then raise check_violation; end if;
 if p_confirmation is distinct from (case p_mode when 'movements' then 'BORRAR MOVIMIENTOS'
 when 'reset' then 'EMPEZAR DE CERO' else 'ELIMINAR MI CUENTA' end) then raise check_violation; end if;
 perform pg_advisory_xact_lock(hashtextextended(u,0));
 delete from public.transactions where user_id=u;
 delete from public.finance_bundle_batches where user_id=u;
 delete from public.finance_import_batches where user_id=u;
 if p_mode <> 'movements' then
   delete from public.accounts where user_id=u;
   delete from public.categories where user_id=u;
   delete from public.account_template_preferences where user_id=u;
   delete from public.category_default_seeds where user_id=u;
 end if;
end;
$$;
revoke all on function public.reset_own_finance_data(text,text) from public,anon;
grant execute on function public.reset_own_finance_data(text,text) to authenticated;

-- Additional live table reconstructed from Supabase column, primary key and RLS metadata.
-- Custom grants and policies could not be verified.
create table public.p_activo (
  id bigint generated by default as identity primary key,
  created_at timestamptz not null default now(),
  num numeric
);
alter table public.p_activo enable row level security;
