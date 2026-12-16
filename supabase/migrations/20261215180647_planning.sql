create unique index accounts_owner_id on public.accounts(user_id,id);

create table public.fixed_expenses (
  id uuid primary key default gen_random_uuid(),
  user_id text not null default (auth.jwt()->>'sub'),
  name text not null check (length(btrim(name)) between 1 and 100),
  amount numeric(20,2) not null check (amount > 0 and amount < 1000000000000000000),
  currency_code text not null check (currency_code in ('ARS','USD')),
  due_day smallint not null check (due_day between 1 and 31),
  start_month date not null check (extract(day from start_month) = 1),
  account_id uuid,
  category_id uuid,
  category_kind text not null default 'expense' check (category_kind = 'expense'),
  unique (user_id, id),
  foreign key (user_id, category_id, category_kind) references public.categories(user_id,id,kind) on delete set null (category_id) deferrable initially immediate,
  foreign key (user_id, account_id) references public.accounts(user_id,id) on delete set null (account_id)
);

create table public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id text not null default (auth.jwt()->>'sub'),
  name text not null check (length(btrim(name)) between 1 and 100),
  amount numeric(20,2) not null check (amount > 0 and amount < 1000000000000000000),
  currency_code text not null check (currency_code in ('ARS','USD')),
  saved numeric(20,2) not null default 0 check (saved between 0 and amount),
  target_date date
);
create index savings_goals_user_idx on public.savings_goals(user_id);

alter table public.fixed_expenses enable row level security;
alter table public.savings_goals enable row level security;
revoke all on public.fixed_expenses, public.savings_goals from public, anon;
grant select, insert, update, delete on public.fixed_expenses, public.savings_goals to authenticated;
create policy fixed_expenses_owner on public.fixed_expenses for all to authenticated
  using (user_id = (select auth.jwt()->>'sub')) with check (user_id = (select auth.jwt()->>'sub'));
create policy savings_goals_owner on public.savings_goals for all to authenticated
  using (user_id = (select auth.jwt()->>'sub')) with check (user_id = (select auth.jwt()->>'sub'));


create table public.user_preferences (
  user_id text primary key default (auth.jwt()->>'sub'),
  dollar_type text not null default 'oficial' check (dollar_type in ('oficial','blue','bolsa','contadoconliqui','mayorista','cripto','tarjeta'))
);

create table public.fixed_expense_periods (
  user_id text not null default (auth.jwt()->>'sub'),
  expense_id uuid not null,
  month date not null check (extract(day from month) = 1),
  due_date date not null check (due_date >= month and due_date < month + interval '1 month'),
  amount numeric(20,2) not null check (amount > 0 and amount < 1000000000000000000),
  currency_code text not null check (currency_code in ('ARS','USD')),
  primary key (user_id,expense_id,month),
  foreign key (user_id,expense_id) references public.fixed_expenses(user_id,id) on delete cascade
);

alter table public.user_preferences enable row level security;
alter table public.fixed_expense_periods enable row level security;
revoke all on public.user_preferences, public.fixed_expense_periods from public, anon;
grant select, insert, update on public.user_preferences to authenticated;
grant select, insert on public.fixed_expense_periods to authenticated;
create policy preferences_owner on public.user_preferences for all to authenticated
  using (user_id = (select auth.jwt()->>'sub')) with check (user_id = (select auth.jwt()->>'sub'));
create policy periods_owner on public.fixed_expense_periods for all to authenticated
  using (user_id = (select auth.jwt()->>'sub')) with check (user_id = (select auth.jwt()->>'sub'));

-- Keep past payments when a recurring expense is removed.
alter table public.transactions
  add column fixed_expense_id uuid,
  add column fixed_month date,
  add column fixed_payment_details jsonb,
  add foreign key (user_id, fixed_expense_id) references public.fixed_expenses(user_id, id)
    on delete set null (fixed_expense_id),
  add foreign key (user_id,fixed_expense_id,fixed_month) references public.fixed_expense_periods(user_id,expense_id,month) on delete set null (fixed_expense_id),
  add constraint fixed_payment_period check (fixed_expense_id is null or
    (fixed_month is not null and extract(day from fixed_month) = 1 and kind = 'expense'));
create unique index fixed_payment_once on public.transactions(user_id, fixed_expense_id, fixed_month)
  where fixed_expense_id is not null;


create function public.sync_fixed_expense_periods(p_id uuid default null)
returns void language plpgsql security invoker set search_path='' as $$
declare u text := auth.jwt()->>'sub';
  current_month date := date_trunc('month', now() at time zone 'America/Argentina/Buenos_Aires')::date;
  plan record;
begin
  if u is null or u='' then raise insufficient_privilege; end if;
  for plan in select * from public.fixed_expenses
    where user_id=u and (p_id is null or id=p_id) order by id for update
  loop
    insert into public.fixed_expense_periods(user_id,expense_id,month,due_date,amount,currency_code)
    select u,plan.id,m::date,
      least(m::date + (plan.due_day-1), (m + interval '1 month')::date - 1),
      plan.amount,plan.currency_code
    from generate_series(plan.start_month::timestamp,current_month::timestamp,interval '1 month') m
    on conflict do nothing;
  end loop;
end;
$$;

create function public.edit_fixed_expense(p_id uuid,p_name text,p_amount numeric,p_currency text,
  p_day smallint,p_account uuid,p_category uuid)
returns void language plpgsql security invoker set search_path='' as $$
begin
  perform public.sync_fixed_expense_periods(p_id);
  update public.fixed_expenses set name=p_name,amount=p_amount,currency_code=p_currency,
    due_day=p_day,account_id=p_account,category_id=p_category
    where user_id=auth.jwt()->>'sub' and id=p_id;
  if not found then raise no_data_found; end if;
end;
$$;

create function public.pay_fixed_expense(p_id uuid,p_month date,p_date date,p_amount numeric,
  p_account uuid,p_currency text,p_rate numeric,p_dollar_type text,p_quote_at timestamptz)
returns uuid language plpgsql security invoker set search_path='' as $$
declare u text := auth.jwt()->>'sub';
  plan public.fixed_expenses%rowtype;
  period public.fixed_expense_periods%rowtype;
  result uuid;
begin
  perform public.sync_fixed_expense_periods(p_id);
  select * into strict plan from public.fixed_expenses where user_id=u and id=p_id;
  select fp.* into period from public.fixed_expense_periods fp
    where fp.user_id=u and fp.expense_id=p_id and not exists (
      select 1 from public.transactions t where t.user_id=u and t.fixed_expense_id=p_id and t.fixed_month=fp.month)
    order by fp.month limit 1;
  if period.month is null or p_month is distinct from period.month then
    raise exception 'El período pendiente cambió' using errcode='P0001';
  end if;
  if plan.account_id is null or plan.account_id is distinct from p_account or plan.category_id is null
    or p_date is null or p_date > (now() at time zone 'America/Argentina/Buenos_Aires')::date
    or (period.currency_code <> p_currency and (p_rate is null or p_rate <= 0 or p_quote_at is null or p_dollar_type is null))
  then raise check_violation; end if;
  insert into public.transactions(user_id,kind,amount,currency_code,account_id,category_id,note,occurred_at,
    fixed_expense_id,fixed_month,fixed_payment_details)
  values (u,'expense',p_amount,p_currency,p_account,plan.category_id,plan.name,
    (p_date + time '12:00') at time zone 'America/Argentina/Buenos_Aires',p_id,period.month,
    jsonb_build_object('original_amount',period.amount,'original_currency',period.currency_code,
      'rate',p_rate,'dollar_type',p_dollar_type,'quote_at',p_quote_at))
  returning id into result;
  return result;
end;
$$;

revoke all on function public.sync_fixed_expense_periods(uuid),
  public.edit_fixed_expense(uuid,text,numeric,text,smallint,uuid,uuid),
  public.pay_fixed_expense(uuid,date,date,numeric,uuid,text,numeric,text,timestamptz) from public, anon;
grant execute on function public.sync_fixed_expense_periods(uuid),
  public.edit_fixed_expense(uuid,text,numeric,text,smallint,uuid,uuid),
  public.pay_fixed_expense(uuid,date,date,numeric,uuid,text,numeric,text,timestamptz) to authenticated;

create or replace function public.reset_own_finance_data(p_mode text, p_confirmation text)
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
   delete from public.fixed_expenses where user_id=u;
   delete from public.user_preferences where user_id=u;
   delete from public.savings_goals where user_id=u;
   delete from public.accounts where user_id=u;
   delete from public.categories where user_id=u;
   delete from public.account_template_preferences where user_id=u;
   delete from public.category_default_seeds where user_id=u;
 end if;
end;
$$;
revoke all on function public.reset_own_finance_data(text,text) from public,anon;
grant execute on function public.reset_own_finance_data(text,text) to authenticated;
