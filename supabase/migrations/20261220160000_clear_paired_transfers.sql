create or replace function public.clear_account_movements(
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

  -- A transfer has two ledger entries. Keep the receipt for idempotency.
  with own_entries as (
    select id from public.transactions
     where user_id = v_user_id
       and (account_id = p_account_id or transfer_account_id = p_account_id)
  ), pairs as (
    select expense_id, income_id from public.account_balance_moves
     where user_id = v_user_id
       and (expense_id in (select id from own_entries)
         or income_id in (select id from own_entries))
  )
  delete from public.transactions
   where user_id = v_user_id and id in (
     select id from own_entries
     union all select expense_id from pairs
     union all select income_id from pairs
   );

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;
