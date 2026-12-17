-- Custom payment methods, per-account icons, and atomic account edits that can
-- unassign movements when the current balance is set to zero.

create table public.account_methods (
  id uuid primary key default gen_random_uuid(),
  user_id text not null default (auth.jwt()->>'sub'),
  name text not null check (length(btrim(name)) between 1 and 120),
  kind text not null check (kind in ('cash', 'bank', 'wallet', 'other')),
  icon text not null check (public.valid_finance_icon(icon)),
  icon_color text not null check (public.valid_finance_icon_color(icon_color)),
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

create index account_methods_user_idx on public.account_methods (user_id);

alter table public.account_methods enable row level security;
revoke all on public.account_methods from public, anon;
grant select, insert, update, delete on public.account_methods to authenticated;

create policy account_methods_select on public.account_methods
  for select to authenticated
  using (user_id = (select auth.jwt()->>'sub'));
create policy account_methods_insert on public.account_methods
  for insert to authenticated
  with check (user_id = (select auth.jwt()->>'sub'));
create policy account_methods_update on public.account_methods
  for update to authenticated
  using (user_id = (select auth.jwt()->>'sub'))
  with check (user_id = (select auth.jwt()->>'sub'));
create policy account_methods_delete on public.account_methods
  for delete to authenticated
  using (user_id = (select auth.jwt()->>'sub'));

create trigger ensure_profile_before_insert before insert on public.account_methods
  for each row execute function public.ensure_profile_exists();

alter table public.account_methods
  add constraint account_methods_profile_fkey foreign key (user_id)
  references public.profiles (user_id) on delete cascade;

alter table public.accounts
  add column icon text,
  add column icon_color text,
  add constraint accounts_icon_check check (icon is null or public.valid_finance_icon(icon)),
  add constraint accounts_icon_color_check check (icon_color is null or public.valid_finance_icon_color(icon_color)),
  add constraint accounts_icon_pair_check check ((icon is null) = (icon_color is null));

-- Applies name, type, currency, icon and current balance in one transaction.
-- When the requested balance is zero and the account is not already at zero,
-- the account's movements are unassigned so they keep counting in the total
-- patrimonio as "sin método de pago".
create or replace function public.update_account_with_balance(
  p_account_id uuid,
  p_name text,
  p_kind text,
  p_currency_code text,
  p_icon text,
  p_icon_color text,
  p_balance numeric
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id text := auth.jwt()->>'sub';
  v_current numeric(20, 2);
  v_delta numeric(20, 2);
begin
  if v_user_id is null or btrim(v_user_id) = '' then
    raise exception 'Sesión no válida' using errcode = '42501';
  end if;

  if p_name is null or length(btrim(p_name)) not between 1 and 120 then
    raise exception 'Nombre inválido' using errcode = '23514';
  end if;
  if p_kind is null or p_kind not in ('cash', 'bank', 'wallet', 'other', 'credit', 'investment') then
    raise exception 'Tipo inválido' using errcode = '23514';
  end if;
  if p_currency_code is null or p_currency_code not in ('ARS', 'USD') then
    raise exception 'Moneda inválida' using errcode = '23514';
  end if;
  if (p_icon is null) <> (p_icon_color is null) then
    raise exception 'Icono inválido' using errcode = '23514';
  end if;
  if p_icon is not null and (
    not public.valid_finance_icon(p_icon) or not public.valid_finance_icon_color(p_icon_color)
  ) then
    raise exception 'Icono inválido' using errcode = '23514';
  end if;
  if p_balance is null
     or p_balance <= -1000000000000000000
     or p_balance >= 1000000000000000000 then
    raise exception 'Saldo inválido' using errcode = '23514';
  end if;

  select opening_balance into v_current
    from public.accounts
   where id = p_account_id
     and user_id = v_user_id
   for update;

  if not found then
    raise exception 'Cuenta no encontrada' using errcode = 'P0002';
  end if;

  select coalesce(sum(
      case
        when kind = 'income' and account_id = p_account_id then amount
        when kind = 'expense' and account_id = p_account_id then -amount
        when kind = 'transfer' and account_id = p_account_id then -amount
        when kind = 'transfer' and transfer_account_id = p_account_id then amount
        else 0
      end
    ), 0)
    into v_delta
    from public.transactions
   where user_id = v_user_id
     and (account_id = p_account_id or transfer_account_id = p_account_id);

  if p_balance = 0 and v_current + v_delta <> 0 then
    update public.transactions
       set account_id = null
     where user_id = v_user_id
       and kind in ('income', 'expense')
       and account_id = p_account_id;

    update public.transactions
       set account_id = null,
           transfer_account_id = null
     where user_id = v_user_id
       and kind = 'transfer'
       and (account_id = p_account_id or transfer_account_id = p_account_id);

    update public.accounts
       set opening_balance = 0,
           name = btrim(p_name),
           kind = p_kind,
           currency_code = p_currency_code,
           icon = p_icon,
           icon_color = p_icon_color
     where id = p_account_id
       and user_id = v_user_id;
  elsif p_balance <> 0 then
    update public.accounts
       set opening_balance = p_balance - v_delta,
           name = btrim(p_name),
           kind = p_kind,
           currency_code = p_currency_code,
           icon = p_icon,
           icon_color = p_icon_color
     where id = p_account_id
       and user_id = v_user_id;
  else
    update public.accounts
       set name = btrim(p_name),
           kind = p_kind,
           currency_code = p_currency_code,
           icon = p_icon,
           icon_color = p_icon_color
     where id = p_account_id
       and user_id = v_user_id;
  end if;
end;
$$;

revoke all on function public.update_account_with_balance(uuid, text, text, text, text, text, numeric)
  from public, anon;
grant execute on function public.update_account_with_balance(uuid, text, text, text, text, text, numeric)
  to authenticated;

-- Reset must also remove custom payment methods.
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
   delete from public.account_methods where user_id=u;
   delete from public.account_template_preferences where user_id=u;
   delete from public.category_default_seeds where user_id=u;
 end if;
end;
$$;
revoke all on function public.reset_own_finance_data(text,text) from public,anon;
grant execute on function public.reset_own_finance_data(text,text) to authenticated;

notify pgrst, 'reload schema';
