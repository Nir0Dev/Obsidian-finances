-- Centralize user relations and profile configuration through public.profiles,
-- preserving functional independence of auxiliary tables and per-table RLS.

create table public.profiles (
  user_id text primary key default (auth.jwt()->>'sub')
    check (length(btrim(user_id)) > 0),
  dollar_type text not null default 'oficial'
    check (dollar_type in ('oficial','blue','bolsa','contadoconliqui','mayorista','cripto','tarjeta')),
  default_currency text not null default 'ARS'
    check (default_currency in ('ARS','USD')),
  timezone text not null default 'America/Argentina/Buenos_Aires'
    check (length(btrim(timezone)) between 1 and 64),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
revoke all on table public.profiles from public, anon, authenticated;
grant select, insert, update on table public.profiles to authenticated;

create policy profiles_select on public.profiles
  for select to authenticated
  using (user_id = (select auth.jwt()->>'sub'));

create policy profiles_insert on public.profiles
  for insert to authenticated
  with check (user_id = (select auth.jwt()->>'sub'));

create policy profiles_update on public.profiles
  for update to authenticated
  using (user_id = (select auth.jwt()->>'sub'))
  with check (user_id = (select auth.jwt()->>'sub'));

create or replace function public.touch_profile_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.touch_profile_updated_at() from public, anon;
grant execute on function public.touch_profile_updated_at() to authenticated;

create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function public.touch_profile_updated_at();

create or replace function public.ensure_user_profile()
returns public.profiles
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user text := auth.jwt()->>'sub';
  v_profile public.profiles%rowtype;
begin
  if v_user is null or btrim(v_user) = '' then
    raise insufficient_privilege using message = 'Authentication required';
  end if;

  insert into public.profiles (user_id)
  values (v_user)
  on conflict (user_id) do nothing;

  select * into strict v_profile
    from public.profiles
   where user_id = v_user;

  return v_profile;
end;
$$;

revoke all on function public.ensure_user_profile() from public, anon;
grant execute on function public.ensure_user_profile() to authenticated;

-- Backfill all existing user_ids across domain and auxiliary tables before adding FKs.
insert into public.profiles (user_id, dollar_type)
select u.user_id, coalesce(up.dollar_type, 'oficial')
from (
  select user_id from public.accounts
  union select user_id from public.categories
  union select user_id from public.transactions
  union select user_id from public.category_default_seeds
  union select user_id from public.account_template_preferences
  union select user_id from public.finance_import_batches
  union select user_id from public.finance_bundle_batches
  union select user_id from public.fixed_expenses
  union select user_id from public.fixed_expense_periods
  union select user_id from public.savings_goals
  union select user_id from public.user_preferences
) u
left join public.user_preferences up on up.user_id = u.user_id
where u.user_id is not null and btrim(u.user_id) <> ''
on conflict (user_id) do update
  set dollar_type = excluded.dollar_type;

-- Transparently ensure a profile exists on first write to any user-owned table (Clerk has no auth.users).
-- SECURITY INVOKER ensures RLS on public.profiles is always respected.
create or replace function public.ensure_profile_exists()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.user_id is not null and btrim(new.user_id) <> ''
     and (
       current_user not in ('authenticated', 'anon')
       or new.user_id = (select auth.jwt()->>'sub')
     ) then
    insert into public.profiles (user_id)
    values (new.user_id)
    on conflict (user_id) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function public.ensure_profile_exists() from public, anon;
grant execute on function public.ensure_profile_exists() to authenticated;

do $$
declare
  t text;
begin
  foreach t in array array[
    'accounts',
    'categories',
    'transactions',
    'category_default_seeds',
    'account_template_preferences',
    'finance_import_batches',
    'finance_bundle_batches',
    'fixed_expenses',
    'fixed_expense_periods',
    'savings_goals',
    'user_preferences'
  ] loop
    if not exists (
      select 1
        from pg_trigger
       where tgname = 'ensure_profile_before_insert'
         and tgrelid = format('public.%I', t)::regclass
    ) then
      execute format(
        'create trigger ensure_profile_before_insert before insert on public.%I for each row execute function public.ensure_profile_exists()',
        t
      );
    end if;
  end loop;
end $$;

-- Register FKs in leaf-to-root order so ON DELETE CASCADE processes transactions before categories
-- (avoiding conflicts with transactions_category_fkey ON DELETE RESTRICT).
do $$
declare
  pair text[];
  pairs text[][] := array[
    array['transactions', 'transactions_profile_fkey'],
    array['fixed_expense_periods', 'fixed_expense_periods_profile_fkey'],
    array['fixed_expenses', 'fixed_expenses_profile_fkey'],
    array['savings_goals', 'savings_goals_profile_fkey'],
    array['accounts', 'accounts_profile_fkey'],
    array['categories', 'categories_profile_fkey'],
    array['account_template_preferences', 'account_template_preferences_profile_fkey'],
    array['category_default_seeds', 'category_default_seeds_profile_fkey'],
    array['finance_import_batches', 'finance_import_batches_profile_fkey'],
    array['finance_bundle_batches', 'finance_bundle_batches_profile_fkey'],
    array['user_preferences', 'user_preferences_profile_fkey']
  ];
begin
  foreach pair slice 1 in array pairs loop
    if not exists (
      select 1
        from pg_constraint
       where conname = pair[2]
         and conrelid = format('public.%I', pair[1])::regclass
    ) then
      execute format(
        'alter table public.%I add constraint %I foreign key (user_id) references public.profiles(user_id) on delete cascade',
        pair[1],
        pair[2]
      );
    end if;
  end loop;
end $$;

-- Zero-downtime bidirectional sync between public.profiles.dollar_type and public.user_preferences.dollar_type.
-- Value guard (IS DISTINCT FROM) prevents trigger recursion deterministically.
create or replace function public.sync_profile_to_user_preferences()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon')
     or new.user_id = (select auth.jwt()->>'sub') then
    insert into public.user_preferences (user_id, dollar_type)
    values (new.user_id, new.dollar_type)
    on conflict (user_id) do update
      set dollar_type = excluded.dollar_type
    where public.user_preferences.dollar_type is distinct from excluded.dollar_type;
  end if;
  return new;
end;
$$;

revoke all on function public.sync_profile_to_user_preferences() from public, anon;
grant execute on function public.sync_profile_to_user_preferences() to authenticated;

create trigger profiles_sync_user_preferences
  after insert or update of dollar_type on public.profiles
  for each row execute function public.sync_profile_to_user_preferences();

create or replace function public.sync_user_preferences_to_profile()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon')
     or new.user_id = (select auth.jwt()->>'sub') then
    insert into public.profiles (user_id, dollar_type)
    values (new.user_id, new.dollar_type)
    on conflict (user_id) do update
      set dollar_type = excluded.dollar_type
    where public.profiles.dollar_type is distinct from excluded.dollar_type;
  end if;
  return new;
end;
$$;

revoke all on function public.sync_user_preferences_to_profile() from public, anon;
grant execute on function public.sync_user_preferences_to_profile() to authenticated;

create trigger user_preferences_sync_profile
  after insert or update of dollar_type on public.user_preferences
  for each row execute function public.sync_user_preferences_to_profile();

-- Restore centralized profile defaults automatically when user_preferences is cleared during reset_own_finance_data.
create or replace function public.reset_profile_on_preferences_clear()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.profiles
     set dollar_type = 'oficial',
         default_currency = 'ARS',
         timezone = 'America/Argentina/Buenos_Aires'
   where user_id = old.user_id;
  return old;
end;
$$;

revoke all on function public.reset_profile_on_preferences_clear() from public, anon;
grant execute on function public.reset_profile_on_preferences_clear() to authenticated;

create trigger user_preferences_reset_profile
  after delete on public.user_preferences
  for each row execute function public.reset_profile_on_preferences_clear();

notify pgrst, 'reload schema';
