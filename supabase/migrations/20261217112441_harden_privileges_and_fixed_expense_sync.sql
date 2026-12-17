-- Harden table privileges (remove inherited Supabase defaults like TRUNCATE)
-- and bound fixed_expenses dates and sync_fixed_expense_periods work per call.

revoke all on table
  public.accounts,
  public.categories,
  public.transactions,
  public.category_default_seeds,
  public.account_template_preferences,
  public.finance_import_batches,
  public.finance_bundle_batches,
  public.fixed_expenses,
  public.savings_goals,
  public.user_preferences,
  public.fixed_expense_periods,
  public.p_activo
from public, anon, authenticated;

do $$
begin
  if to_regclass('public.p_activo_id_seq') is not null then
    revoke all on sequence public.p_activo_id_seq from public, anon, authenticated;
  end if;
end $$;

grant select, insert, update, delete on table
  public.accounts,
  public.categories,
  public.transactions,
  public.fixed_expenses,
  public.savings_goals
to authenticated;

grant select, insert, update on table
  public.account_template_preferences,
  public.user_preferences
to authenticated;

grant select, insert on table
  public.category_default_seeds,
  public.finance_import_batches,
  public.finance_bundle_batches,
  public.fixed_expense_periods
to authenticated;

do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conname = 'fixed_expenses_start_month_range'
       and conrelid = 'public.fixed_expenses'::regclass
  ) then
    alter table public.fixed_expenses
      add constraint fixed_expenses_start_month_range
      check (start_month >= date '2000-01-01' and start_month <= date '2099-12-01');
  end if;

  if not exists (
    select 1
      from pg_constraint
     where conname = 'fixed_expenses_schedule_from_range'
       and conrelid = 'public.fixed_expenses'::regclass
  ) then
    alter table public.fixed_expenses
      add constraint fixed_expenses_schedule_from_range
      check (
        schedule_from is null
        or (schedule_from >= date '2000-01-01' and schedule_from <= date '2099-12-01')
      );
  end if;
end $$;

create or replace function public.sync_fixed_expense_periods(p_id uuid default null)
returns void language plpgsql security invoker set search_path='' as $$
declare
  u text := auth.jwt()->>'sub';
  current_month date := date_trunc('month', now() at time zone 'America/Argentina/Buenos_Aires')::date;
  first_month date;
  last_synced date;
  series_start date;
  plan record;
  v_max_per_plan constant integer := 400;
  v_remaining integer := 1000;
  v_limit integer;
  v_inserted integer;
begin
  if u is null or u = '' then raise insufficient_privilege; end if;

  for plan in
    select * from public.fixed_expenses
     where user_id = u and (p_id is null or id = p_id)
     order by id
     for update
  loop
    exit when v_remaining <= 0;

    first_month := greatest(
      coalesce(plan.schedule_from, plan.start_month),
      plan.start_month,
      date '2000-01-01'
    );
    continue when first_month > current_month;

    select max(fp.month) into last_synced
      from public.fixed_expense_periods fp
     where fp.user_id = u
       and fp.expense_id = plan.id
       and fp.month >= first_month;

    v_limit := least(v_max_per_plan, v_remaining);

    if plan.frequency = 'weekly' then
      series_start := case
        when last_synced is null then first_month
        else last_synced + 1
      end;
      series_start := series_start + ((plan.due_weekday - extract(isodow from series_start)::int + 7) % 7);
      continue when series_start > (current_month + interval '1 month - 1 day')::date;

      insert into public.fixed_expense_periods(user_id, expense_id, month, due_date, amount, currency_code)
      select u, plan.id, d::date, d::date, plan.amount, plan.currency_code
      from generate_series(
        series_start::timestamp,
        (current_month + interval '1 month - 1 day')::timestamp,
        interval '7 days'
      ) d
      limit v_limit
      on conflict do nothing;
    else
      series_start := case
        when last_synced is null then first_month
        else (last_synced + interval '1 month')::date
      end;
      continue when series_start > current_month;

      insert into public.fixed_expense_periods(user_id, expense_id, month, due_date, amount, currency_code)
      select u, plan.id, m::date,
        least(m::date + (plan.due_day - 1), (m + interval '1 month')::date - 1),
        plan.amount, plan.currency_code
      from generate_series(series_start::timestamp, current_month::timestamp, interval '1 month') m
      where plan.frequency = 'monthly' or extract(month from m) = plan.due_month
      limit v_limit
      on conflict do nothing;
    end if;

    get diagnostics v_inserted = row_count;
    v_remaining := v_remaining - v_inserted;
  end loop;
end;
$$;

revoke all on function public.sync_fixed_expense_periods(uuid) from public, anon;
grant execute on function public.sync_fixed_expense_periods(uuid) to authenticated;
