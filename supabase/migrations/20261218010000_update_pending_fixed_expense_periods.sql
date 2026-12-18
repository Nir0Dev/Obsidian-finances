-- Allow updating unpaid fixed_expense_periods when editing a fixed expense's amount or currency.
grant update on public.fixed_expense_periods to authenticated;

create or replace function public.edit_fixed_expense_schedule(
  p_id uuid,
  p_name text,
  p_amount numeric,
  p_currency text,
  p_day smallint,
  p_account uuid,
  p_category uuid,
  p_frequency text,
  p_weekday smallint,
  p_due_month smallint
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user text := auth.jwt()->>'sub';
begin
  perform public.sync_fixed_expense_periods(p_id);

  update public.fixed_expenses
     set name = p_name,
         amount = p_amount,
         currency_code = p_currency,
         due_day = p_day,
         account_id = p_account,
         category_id = p_category,
         frequency = p_frequency,
         due_weekday = p_weekday,
         due_month = p_due_month,
         schedule_from = greatest(
           start_month,
           (date_trunc('month', now() at time zone 'America/Argentina/Buenos_Aires') + interval '1 month')::date
         )
   where user_id = v_user
     and id = p_id;

  if not found then
    raise no_data_found;
  end if;

  update public.fixed_expense_periods fp
     set amount = p_amount,
         currency_code = p_currency
   where fp.user_id = v_user
     and fp.expense_id = p_id
     and not exists (
       select 1
         from public.transactions t
        where t.user_id = v_user
          and t.fixed_expense_id = p_id
          and t.fixed_month = fp.month
     );
end;
$$;

revoke all on function public.edit_fixed_expense_schedule(uuid, text, numeric, text, smallint, uuid, uuid, text, smallint, smallint) from public, anon;
grant execute on function public.edit_fixed_expense_schedule(uuid, text, numeric, text, smallint, uuid, uuid, text, smallint, smallint) to authenticated;
