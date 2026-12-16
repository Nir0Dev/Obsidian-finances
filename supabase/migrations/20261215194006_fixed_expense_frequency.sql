alter table public.fixed_expenses
  add column frequency text not null default 'monthly' check (frequency in ('monthly','weekly','yearly')),
  add column due_weekday smallint check (due_weekday between 1 and 7),
  add column due_month smallint check (due_month between 1 and 12),
  add column schedule_from date check (extract(day from schedule_from) = 1),
  add constraint fixed_expense_schedule check (
    case frequency
      when 'weekly' then due_weekday is not null and due_month is null
      when 'yearly' then due_weekday is null and due_month is not null
        and due_day <= extract(day from (make_date(2000,due_month,1) + interval '1 month - 1 day'))
      else due_weekday is null and due_month is null
    end
  );

-- Preserve existing monthly keys. New weekly keys use the actual due date.
alter table public.fixed_expense_periods
  drop constraint fixed_expense_periods_month_check,
  add constraint fixed_expense_period_key check (month = date_trunc('month', due_date::timestamp)::date or month = due_date);
alter table public.transactions
  drop constraint fixed_payment_period,
  add constraint fixed_payment_period check (fixed_expense_id is null or (fixed_month is not null and kind = 'expense'));

create or replace function public.sync_fixed_expense_periods(p_id uuid default null)
returns void language plpgsql security invoker set search_path='' as $$
declare
  u text := auth.jwt()->>'sub';
  current_month date := date_trunc('month', now() at time zone 'America/Argentina/Buenos_Aires')::date;
  first_month date;
  plan record;
begin
  if u is null or u='' then raise insufficient_privilege; end if;
  for plan in select * from public.fixed_expenses
    where user_id=u and (p_id is null or id=p_id) order by id for update
  loop
    first_month := greatest(plan.start_month,plan.schedule_from);
    if plan.frequency = 'weekly' then
      insert into public.fixed_expense_periods(user_id,expense_id,month,due_date,amount,currency_code)
      select u,plan.id,d::date,d::date,plan.amount,plan.currency_code
      from generate_series(
        (first_month + ((plan.due_weekday - extract(isodow from first_month)::int + 7) % 7))::timestamp,
        current_month + interval '1 month - 1 day',interval '7 days'
      ) d on conflict do nothing;
    else
      insert into public.fixed_expense_periods(user_id,expense_id,month,due_date,amount,currency_code)
      select u,plan.id,m::date,
        least(m::date + (plan.due_day-1), (m + interval '1 month')::date - 1),
        plan.amount,plan.currency_code
      from generate_series(first_month::timestamp,current_month::timestamp,interval '1 month') m
      where plan.frequency = 'monthly' or extract(month from m) = plan.due_month
      on conflict do nothing;
    end if;
  end loop;
end;
$$;

create function public.edit_fixed_expense_schedule(p_id uuid,p_name text,p_amount numeric,p_currency text,
  p_day smallint,p_account uuid,p_category uuid,p_frequency text,p_weekday smallint,p_due_month smallint)
returns void language plpgsql security invoker set search_path='' as $$
begin
  perform public.sync_fixed_expense_periods(p_id);
  update public.fixed_expenses set name=p_name,amount=p_amount,currency_code=p_currency,
    due_day=p_day,account_id=p_account,category_id=p_category,
    frequency=p_frequency,due_weekday=p_weekday,due_month=p_due_month,
    schedule_from=greatest(start_month,(date_trunc('month',now() at time zone 'America/Argentina/Buenos_Aires') + interval '1 month')::date)
    where user_id=auth.jwt()->>'sub' and id=p_id;
  if not found then raise no_data_found; end if;
end;
$$;

revoke all on function public.edit_fixed_expense_schedule(uuid,text,numeric,text,smallint,uuid,uuid,text,smallint,smallint) from public, anon;
grant execute on function public.edit_fixed_expense_schedule(uuid,text,numeric,text,smallint,uuid,uuid,text,smallint,smallint) to authenticated;
