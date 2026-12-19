-- Enforce the configured revolving credit limit on every ledger write.
create function public.credit_card_guard_available() returns trigger
language plpgsql volatile security definer set search_path='' as $guard$
declare
  old_effect numeric := 0;
  debt numeric;
  card_limit numeric;
begin
  -- Credits, refunds, deletions and unrelated ledger edits must never be blocked.
  if new.kind not in ('expense','transfer') or new.account_id is null then return new; end if;
  if tg_op='UPDATE' and old.user_id=new.user_id then
    if old.account_id=new.account_id and old.kind in ('expense','transfer') then
      old_effect:=old.amount;
    elsif (old.kind='income' and old.account_id=new.account_id)
       or (old.kind='transfer' and old.transfer_account_id=new.account_id) then
      old_effect:=-old.amount;
    end if;
    if new.amount<=old_effect then return new; end if;
  end if;

  -- Configuration, payments, refunds and adjustments cooperate with this owner lock.
  -- Take it before reading configuration to include concurrent opt-ins.
  perform pg_advisory_xact_lock(hashtextextended(new.user_id,0));
  select c.credit_limit into card_limit from public.credit_card_configs c
  where c.user_id=new.user_id and c.account_id=new.account_id;
  if card_limit is null then return new; end if;
  if exists(select from public.credit_card_adjustments a where a.user_id=new.user_id
      and a.account_id=new.account_id and a.transaction_id=new.id)
    or exists(select from public.credit_card_posting_context x where x.xid=txid_current()
      and x.owner_id=new.user_id and x.card_id=new.account_id) then
    return new;
  end if;
  -- The post-lock ledger read must see a concurrently committed consumption.
  if current_setting('transaction_isolation')<>'read committed' then
    raise serialization_failure using message='Reintentá el consumo con una transacción de lectura confirmada.';
  end if;
  select -a.opening_balance + coalesce((select sum(case
    when t.kind='expense' or (t.kind='transfer' and t.account_id=a.id) then t.amount else -t.amount end)
    from public.transactions t where t.user_id=a.user_id
      and (t.account_id=a.id or t.transfer_account_id=a.id)),0)
  into debt from public.accounts a where a.user_id=new.user_id and a.id=new.account_id;
  if new.amount-old_effect > greatest(0,card_limit-greatest(0,debt)) then
    raise check_violation using message='Crédito disponible insuficiente para este consumo.';
  end if;
  return new;
end
$guard$;
revoke all on function public.credit_card_guard_available() from public,anon,authenticated;
create trigger credit_card_available_before_write before insert or update on public.transactions
for each row execute function public.credit_card_guard_available();