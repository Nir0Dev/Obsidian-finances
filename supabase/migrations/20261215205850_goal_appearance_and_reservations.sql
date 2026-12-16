alter table public.savings_goals
  add column icon text not null default 'piggy-bank' check (icon ~ '^[a-z0-9-]{1,40}$'),
  add column icon_color text not null default '#9085e9' check (icon_color ~ '^#[0-9a-f]{6}$'),
  add column account_id uuid,
  add constraint savings_goals_account_fkey
    foreign key (user_id, account_id, currency_code)
    references public.accounts(user_id, id, currency_code) on delete set null (account_id);

create index savings_goals_account_idx on public.savings_goals(user_id, account_id)
  where account_id is not null;

create function public.check_savings_goal_reservation() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  balance numeric;
  reserved numeric;
begin
  if new.account_id is null or new.saved = 0 then return new; end if;
  if tg_op = 'UPDATE' then
    if (new.user_id, new.account_id, new.currency_code) is not distinct from
       (old.user_id, old.account_id, old.currency_code) and new.saved <= old.saved then
      return new;
    end if;
  end if;

  -- Serialize reservations for the same account.
  select opening_balance into balance from public.accounts
    where id = new.account_id and user_id = new.user_id and currency_code = new.currency_code
    for no key update;
  if not found then
    raise exception using errcode = '23503', message = 'Invalid savings goal account';
  end if;

  select balance + coalesce(sum(
    case when transfer_account_id = new.account_id or kind = 'income' then amount else -amount end
  ), 0) into balance
    from public.transactions
    where user_id = new.user_id and currency_code = new.currency_code
      and (account_id = new.account_id or transfer_account_id = new.account_id);
  select coalesce(sum(saved), 0) into reserved from public.savings_goals
    where user_id = new.user_id and account_id = new.account_id and id <> new.id;
  if new.saved > balance - reserved then
    raise exception using errcode = 'P0001', message = 'Insufficient balance for savings goal';
  end if;
  return new;
end;
$$;

revoke all on function public.check_savings_goal_reservation() from public, anon;
create trigger check_savings_goal_reservation
  before insert or update of user_id, account_id, currency_code, saved on public.savings_goals
  for each row execute function public.check_savings_goal_reservation();
