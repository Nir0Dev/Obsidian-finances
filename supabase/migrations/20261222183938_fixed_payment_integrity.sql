create function public.record_fixed_expense_payment(
  p_owner text, p_id uuid, p_month date, p_date date, p_expected_debit numeric,
  p_account uuid, p_currency text, p_rate numeric, p_dollar_type text, p_quote_at timestamptz
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  plan public.fixed_expenses%rowtype;
  period public.fixed_expense_periods%rowtype;
  debit_currency text;
  debit numeric;
  result uuid;
begin
  select * into strict plan from public.fixed_expenses
    where user_id = p_owner and id = p_id for update;
  select fp.* into period from public.fixed_expense_periods fp
    where fp.user_id = p_owner and fp.expense_id = p_id and not exists (
      select 1 from public.transactions t
      where t.user_id = p_owner and t.fixed_expense_id = p_id and t.fixed_month = fp.month
    )
    order by fp.month limit 1 for share;

  if period.month is null or p_month is distinct from period.month
    or date_trunc('month', period.due_date) > date_trunc('month', today)
  then raise exception 'El período pendiente cambió' using errcode = 'P0001'; end if;

  select currency_code into debit_currency from public.accounts
    where user_id = p_owner and id = plan.account_id for share;
  if debit_currency is null or debit_currency is distinct from p_currency
    or plan.account_id is distinct from p_account or plan.category_id is null
    or p_date is null or p_date > today
  then raise check_violation; end if;

  if period.currency_code = debit_currency then
    debit := period.amount;
    p_rate := null;
    p_dollar_type := null;
    p_quote_at := null;
  else
    if p_rate is null or p_rate <= 0 or p_rate >= 'Infinity'::numeric
      or p_dollar_type is null or p_quote_at is null
    then raise check_violation; end if;
    debit := round(case when period.currency_code = 'USD'
      then period.amount * p_rate else period.amount / p_rate end, 2);
  end if;

  if debit is distinct from p_expected_debit then
    raise exception 'Cambió el importe del período' using errcode = 'P0001';
  end if;

  insert into public.transactions(user_id, kind, amount, currency_code, account_id, category_id,
    note, occurred_at, fixed_expense_id, fixed_month, fixed_payment_details)
  values (p_owner, 'expense', debit, debit_currency, plan.account_id, plan.category_id, plan.name,
    (p_date + time '12:00') at time zone 'America/Argentina/Buenos_Aires', p_id, period.month,
    jsonb_build_object('original_amount', period.amount, 'original_currency', period.currency_code,
      'rate', p_rate, 'dollar_type', p_dollar_type, 'quote_at', p_quote_at))
  returning id into result;
  return result;
end;
$$;

revoke all on function public.record_fixed_expense_payment(text,uuid,date,date,numeric,uuid,text,numeric,text,timestamptz)
  from public, anon, authenticated;
grant execute on function public.record_fixed_expense_payment(text,uuid,date,date,numeric,uuid,text,numeric,text,timestamptz)
  to service_role;
revoke execute on function public.pay_fixed_expense(uuid,date,date,numeric,uuid,text,numeric,text,timestamptz)
  from public, anon, authenticated;

create function public.protect_fixed_payment()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.fixed_expense_id is not null then
    if pg_trigger_depth() > 1 and
      (to_jsonb(new) - 'account_id' - 'fixed_expense_id') = (to_jsonb(old) - 'account_id' - 'fixed_expense_id')
      and (new.account_id is null or new.account_id = old.account_id)
      and (new.fixed_expense_id is null or new.fixed_expense_id = old.fixed_expense_id)
    then return new; end if;
    if (to_jsonb(new) - 'occurred_at') is distinct from (to_jsonb(old) - 'occurred_at')
      or (new.occurred_at at time zone 'America/Argentina/Buenos_Aires')::date >
        (now() at time zone 'America/Argentina/Buenos_Aires')::date
    then raise check_violation using message = 'Solo se puede corregir la fecha del pago'; end if;
  elsif new.fixed_expense_id is not null and (tg_op = 'UPDATE' or current_user in ('authenticated', 'anon')) then
    raise insufficient_privilege using message = 'Usá el flujo de pago de gastos fijos';
  end if;
  return new;
end;
$$;

create trigger protect_fixed_payment before insert or update on public.transactions
  for each row execute function public.protect_fixed_payment();
