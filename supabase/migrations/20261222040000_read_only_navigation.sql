create function public.seed_categories_for(clerk_user_id text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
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

create or replace function public.sync_periods_for(u text, p_id uuid)
returns void language plpgsql security invoker set search_path='' as $$
declare
  current_month date := date_trunc('month', now() at time zone 'America/Argentina/Buenos_Aires')::date;
  through_month date := (current_month + interval '1 month')::date;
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
    continue when first_month > through_month;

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
      continue when series_start > (through_month + interval '1 month - 1 day')::date;

      insert into public.fixed_expense_periods(user_id, expense_id, month, due_date, amount, currency_code)
      select u, plan.id, d::date, d::date, plan.amount, plan.currency_code
      from generate_series(
        series_start::timestamp,
        (through_month + interval '1 month - 1 day')::timestamp,
        interval '7 days'
      ) d
      limit v_limit
      on conflict do nothing;
    else
      series_start := case
        when last_synced is null then first_month
        else (last_synced + interval '1 month')::date
      end;
      continue when series_start > through_month;

      insert into public.fixed_expense_periods(user_id, expense_id, month, due_date, amount, currency_code)
      select u, plan.id, m::date,
        least(m::date + (plan.due_day - 1), (m + interval '1 month')::date - 1),
        plan.amount, plan.currency_code
      from generate_series(series_start::timestamp, through_month::timestamp, interval '1 month') m
      where plan.frequency = 'monthly' or extract(month from m) = plan.due_month
      limit v_limit
      on conflict do nothing;
    end if;

    get diagnostics v_inserted = row_count;
    v_remaining := v_remaining - v_inserted;
  end loop;
end;
$$;

revoke all on function public.seed_categories_for(text), public.sync_periods_for(text, uuid) from public, anon, authenticated;
grant execute on function public.seed_categories_for(text) to service_role;

create function public.sync_fixed_expense_periods_daily()
returns void language plpgsql security definer set search_path = '' as $$
declare owner text;
begin
  for owner in select distinct user_id from public.fixed_expenses order by user_id loop
    perform public.sync_periods_for(owner, null);
  end loop;
end;
$$;
revoke all on function public.sync_fixed_expense_periods_daily() from public, anon, authenticated;
grant execute on function public.sync_fixed_expense_periods_daily() to service_role;

create function public.refresh_saved_deadlines()
returns trigger language plpgsql security definer set search_path = '' as $$
declare owner text := coalesce(new.user_id, old.user_id);
begin
  if tg_table_name = 'transactions' and coalesce(to_jsonb(new)->>'fixed_expense_id', to_jsonb(old)->>'fixed_expense_id') is null then
    return null;
  end if;
  if tg_table_name = 'fixed_expenses' then
    if tg_op = 'UPDATE' then
      delete from public.fixed_expense_periods fp
      where fp.user_id = owner and fp.expense_id = new.id
        and fp.month >= (date_trunc('month', now() at time zone 'America/Argentina/Buenos_Aires') + interval '1 month')::date
        and not exists (
          select 1 from public.transactions t
          where t.user_id = owner and t.fixed_expense_id = fp.expense_id and t.fixed_month = fp.month
        );
    end if;
    if tg_op in ('INSERT', 'UPDATE') then
      perform public.sync_periods_for(owner, new.id);
    end if;
  end if;
  perform public.alert_inbox_generate(owner);
  return null;
end;
$$;
revoke all on function public.refresh_saved_deadlines() from public, anon, authenticated;
create constraint trigger fixed_expenses_refresh_deadlines after insert or update or delete on public.fixed_expenses
  deferrable initially deferred for each row execute function public.refresh_saved_deadlines();
create constraint trigger credit_card_statements_refresh_deadlines after insert or update or delete on public.credit_card_statements
  deferrable initially deferred for each row execute function public.refresh_saved_deadlines();
create constraint trigger credit_card_payments_refresh_deadlines after insert or update or delete on public.credit_card_payments
  deferrable initially deferred for each row execute function public.refresh_saved_deadlines();
create constraint trigger transactions_refresh_deadlines after insert or update or delete on public.transactions
  deferrable initially deferred for each row execute function public.refresh_saved_deadlines();

select public.seed_categories_for(user_id) from public.profiles;
