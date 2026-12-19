-- Credit cards are optional metadata on existing accounts. Nothing here migrates a user's ledger.
create table public.credit_card_configs (
  account_id uuid primary key, user_id text not null, currency_code text not null check(currency_code in ('ARS','USD')),
  bank text not null default '' check(length(bank)<=120), network text not null check(network in ('visa','mastercard','amex','other')),
  last_four text check(last_four ~ '^[0-9]{4}$'), credit_limit numeric(20,2) check(credit_limit>0 and credit_limit<1e18),
  closing_day smallint check(closing_day between 1 and 31), due_day smallint check(due_day between 1 and 31),
  tracking_from date not null check(isfinite(tracking_from)), created_at timestamptz not null default now(),
  unique(user_id,account_id), foreign key(user_id,account_id,currency_code) references public.accounts(user_id,id,currency_code) on delete restrict
);
create table public.credit_card_statements (
  id uuid primary key default gen_random_uuid(), user_id text not null, account_id uuid not null,
  cycle_start date not null, snapshot_close date not null, snapshot_total numeric(20,2) not null,
  closing_date date not null, due_date date not null, recorded_total numeric(20,2) not null,
  official_total numeric(20,2), confirmed_available numeric(20,2) check(confirmed_available>=0),
  confirmed_at timestamptz, created_at timestamptz not null default now(),
  check(isfinite(closing_date) and isfinite(due_date) and due_date>closing_date and closing_date>=cycle_start),
  check(official_total is null or official_total>=0), unique(user_id,id,account_id),unique(account_id,closing_date),
  foreign key(user_id,account_id) references public.credit_card_configs(user_id,account_id)
);
create table public.credit_card_payments (
  id uuid primary key, user_id text not null, account_id uuid not null, statement_id uuid not null,
  source_account_id uuid not null, amount numeric(20,2) not null check(amount>0), paid_on date not null,
  created_at timestamptz not null default now(), expense_id uuid not null unique references public.transactions(id), income_id uuid not null unique references public.transactions(id),
  reversed_at timestamptz, reverse_expense_id uuid unique references public.transactions(id), reverse_income_id uuid unique references public.transactions(id),
  foreign key(user_id,statement_id,account_id) references public.credit_card_statements(user_id,id,account_id)
);
create table public.credit_card_adjustments (
  id uuid primary key, user_id text not null, account_id uuid not null, statement_id uuid not null,
  kind text not null check(kind in ('interest','tax','fee')), amount numeric(20,2) not null check(amount>0),
  posted_on date not null, transaction_id uuid not null unique references public.transactions(id) deferrable initially deferred,
  foreign key(user_id,statement_id,account_id) references public.credit_card_statements(user_id,id,account_id)
);
-- The command journal is both the idempotency key and an append-only, owner-scoped audit.
create table public.credit_card_events (
  user_id text not null references public.profiles(user_id) on delete cascade, request_id uuid not null,
  operation text not null, account_id uuid not null, payload jsonb not null, result jsonb not null,
  created_at timestamptz not null default now(), primary key(user_id,request_id)
);
create index credit_card_statements_owner_close on public.credit_card_statements(user_id,account_id,closing_date desc);
create index credit_card_payment_statement on public.credit_card_payments(user_id,statement_id);
create index credit_card_charge_statement on public.credit_card_adjustments(user_id,statement_id);
do $$ declare t text; begin
  foreach t in array array['credit_card_configs','credit_card_statements','credit_card_payments','credit_card_adjustments','credit_card_events'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on table public.%I from public, anon, authenticated',t);
    execute format('grant select on table public.%I to authenticated',t);
    execute format('create policy owner_select on public.%I for select to authenticated using(user_id=(select auth.jwt()->>''sub''))',t);
  end loop;
end $$;

-- Compute cumulative ledger debt at local end of day. Opening balances remain untouched.
create function public.credit_card_snapshot(p_owner text,p_account uuid,p_end date,p_exclude_statement uuid)
returns numeric language sql stable set search_path='' as $$
  select -a.opening_balance + coalesce((select sum(case when t.kind='expense' or (t.kind='transfer' and t.account_id=a.id) then t.amount else -t.amount end)
    from public.transactions t where t.user_id=a.user_id and (t.account_id=a.id or t.transfer_account_id=a.id)
    and t.occurred_at < ((p_end+1)::timestamp at time zone 'America/Argentina/Buenos_Aires')
    and not exists(select from public.credit_card_adjustments adj where adj.statement_id=p_exclude_statement and adj.transaction_id=t.id)),0)
  from public.accounts a where a.user_id=p_owner and a.id=p_account
$$;
revoke all on function public.credit_card_snapshot(text,uuid,date,uuid) from public,anon,authenticated;

-- An in-flight posting marker is private and transaction-scoped; only the controlled RPC can write it.
create table public.credit_card_posting_context (xid bigint primary key, owner_id text not null, card_id uuid not null);
alter table public.credit_card_posting_context enable row level security;
revoke all on public.credit_card_posting_context from public,anon,authenticated;

-- All ordinary pathways, including edits in Movimientos, must honor closed periods and payment integrity.
create function public.credit_card_guard_ledger() returns trigger language plpgsql security definer set search_path='' as $$
declare u text; begin
  if tg_op<>'INSERT' then
    if exists(select from public.credit_card_payments p where old.user_id=p.user_id and old.id in(p.expense_id,p.income_id,p.reverse_expense_id,p.reverse_income_id))
      or exists(select from public.credit_card_adjustments a where a.transaction_id=old.id) then
      raise check_violation using message='Este asiento pertenece a un pago o ajuste de tarjeta. Corregilo desde su resumen.';
    end if;
  end if;
  if tg_op='DELETE' then u:=old.user_id; else u:=new.user_id; end if;
  if tg_op='INSERT' and not exists(select from public.credit_card_configs where user_id=u and account_id in(new.account_id,new.transfer_account_id)) then return new; end if;
  if tg_op='DELETE' and not exists(select from public.credit_card_configs where user_id=u and account_id in(old.account_id,old.transfer_account_id)) then return old; end if;
  if tg_op='UPDATE' and not exists(select from public.credit_card_configs where user_id=u and account_id in(old.account_id,old.transfer_account_id,new.account_id,new.transfer_account_id)) then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(u,0));
  if tg_op<>'INSERT' then
    if exists(select from public.credit_card_statements s where s.user_id=u and s.account_id in(old.account_id,old.transfer_account_id)
      and old.occurred_at < ((s.closing_date+1)::timestamp at time zone 'America/Argentina/Buenos_Aires')) then
      raise check_violation using message='Movimiento incluido en un cierre: registrá un ajuste sin borrar el original.';
    end if;
  end if;
  if tg_op<>'DELETE' then
    if exists(select from public.credit_card_statements s where s.user_id=u and s.account_id in(new.account_id,new.transfer_account_id)
      and new.occurred_at < ((s.closing_date+1)::timestamp at time zone 'America/Argentina/Buenos_Aires'))
      and not exists(select from public.credit_card_adjustments a where a.user_id=u and a.transaction_id=new.id)
      and not exists(select from public.credit_card_posting_context x where x.xid=txid_current() and x.owner_id=u and x.card_id=new.account_id) then
      raise check_violation using message='Fecha de un ciclo cerrado: registrá el ajuste desde el resumen.';
    end if;
    return new;
  end if;
  return old;
end $$;
revoke all on function public.credit_card_guard_ledger() from public,anon,authenticated;
create trigger credit_card_protect_ledger before insert or update or delete on public.transactions
  for each row execute function public.credit_card_guard_ledger();
create function public.credit_card_guard_account() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if (old.kind,old.currency_code,old.opening_balance,old.user_id) is distinct from (new.kind,new.currency_code,new.opening_balance,new.user_id)
    and exists(select from public.credit_card_configs where account_id=old.id) then
    raise check_violation using message='Una tarjeta configurada conserva su moneda, tipo y saldo inicial.';
  end if;
  return new;
end $$;
revoke all on function public.credit_card_guard_account() from public,anon,authenticated;
create trigger credit_card_protect_account before update on public.accounts for each row execute function public.credit_card_guard_account();

-- Each snapshot is cumulative, not a separate debt. A later payment against a carried
-- balance must reduce every overlapping unpaid statement, without a second ledger entry.
create function public.credit_card_applied_paid(p_s public.credit_card_statements)
returns numeric language sql stable security invoker set search_path='' as $applied$
  with ledger as (
    select coalesce(sum(p.amount) filter(where p.statement_id=p_s.id),0) as direct,
      coalesce(sum(p.amount) filter(where p.statement_id<>p_s.id and
        (p.paid_on>p_s.closing_date or (p.paid_on=p_s.closing_date and p.created_at>p_s.created_at))),0) as carried
    from public.credit_card_payments p where p.user_id=p_s.user_id and p.account_id=p_s.account_id and p.reversed_at is null
  )
  select direct + least(carried,greatest(0,coalesce(p_s.official_total,p_s.recorded_total+
      coalesce((select sum(a.amount) from public.credit_card_adjustments a where a.user_id=p_s.user_id and a.statement_id=p_s.id),0))-direct))
    from ledger where p_s.user_id=auth.jwt()->>'sub'
$applied$;
revoke all on function public.credit_card_applied_paid(public.credit_card_statements) from public,anon,authenticated;
grant execute on function public.credit_card_applied_paid(public.credit_card_statements) to authenticated;
create view public.credit_card_statement_totals with (security_invoker=true) as
  select s.*,public.credit_card_applied_paid(s) as paid_total, coalesce((select sum(a.amount) from public.credit_card_adjustments a
    where a.user_id=s.user_id and a.statement_id=s.id),0) as adjustment_total from public.credit_card_statements s;
revoke all on public.credit_card_statement_totals from public,anon,authenticated;
grant select on public.credit_card_statement_totals to authenticated;

create function public.credit_card_command(p_operation text, p_request_id uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  u text := nullif(auth.jwt()->>'sub',''); data jsonb := p_payload; previous public.credit_card_events%rowtype;
  a uuid; statement uuid; source uuid; category uuid; tx uuid; c public.credit_card_configs%rowtype;
  s public.credit_card_statements%rowtype; pay public.credit_card_payments%rowtype; acc public.accounts%rowtype;
  today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  d date; due date; start_day date; n numeric; amt numeric; delta numeric; note text; res jsonb; pair jsonb;
  date_changed boolean; k text; previous_due numeric; credited numeric; tstamp timestamptz; allowed text[];
begin
  if u is null then raise insufficient_privilege using message='Sesión requerida.'; end if;
  if p_request_id is null or jsonb_typeof(data) is distinct from 'object' or octet_length(data::text)>4000 then
    raise check_violation using message='Solicitud inválida.'; end if;
  allowed := case p_operation
    when 'configure' then array['account_id','name','bank','network','last_four','currency_code','credit_limit','closing_day','due_day','tracking_from','opening_debt','effective_on']
    when 'close' then array['account_id','closing_date','due_date']
    when 'reconcile' then array['account_id','statement_id','official_total','closing_date','due_date','confirmed_available','confirmed_at']
    when 'purchase' then array['account_id','amount','posted_on','category_id','note']
    when 'refund' then array['account_id','amount','posted_on','category_id','note']
    when 'charge' then array['account_id','statement_id','amount','posted_on','category_id','note','kind']
    when 'payment' then array['account_id','statement_id','amount','source_account_id','paid_on']
    when 'reverse' then array['account_id','payment_id']
    else null end;
  if allowed is null or (data-allowed)<>'{}'::jsonb then raise check_violation using message='Campos inválidos.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(u,0));
  select * into previous from public.credit_card_events where user_id=u and request_id=p_request_id;
  if found then
    if previous.operation<>p_operation or previous.payload<>data then raise unique_violation using message='Identificador de solicitud reutilizado.'; end if;
    return previous.result || '{"already_saved":true}'::jsonb;
  end if;
  foreach k in array array['amount','opening_debt','credit_limit','official_total','confirmed_available'] loop
    if nullif(data->>k,'') is not null and (data->>k !~ '^([0-9]{1,18})([.][0-9]{1,2})?$' or (data->>k)::numeric>=1e18) then
      raise check_violation using message='Importe inválido.'; end if;
  end loop;
  a:=nullif(data->>'account_id','')::uuid;
  statement:=nullif(data->>'statement_id','')::uuid;
  if p_operation='configure' then
    if length(btrim(coalesce(data->>'name',''))) not between 1 and 120 or
      coalesce(data->>'currency_code','') not in ('ARS','USD') or coalesce(data->>'network','') not in ('visa','mastercard','amex','other') then
      raise check_violation using message='Revisá nombre, moneda y red.'; end if;
    d:=nullif(data->>'tracking_from','')::date;
    if d is not null and (not isfinite(d) or d>today) then raise check_violation using message='El inicio del seguimiento no puede estar en el futuro.'; end if;
    if a is null then
      d:=coalesce(d,today);
      insert into public.accounts(user_id,name,kind,currency_code,opening_balance,icon,icon_color)
        values(u,btrim(data->>'name'),'credit',data->>'currency_code',-coalesce(nullif(data->>'opening_debt','')::numeric,0),'credit-card','#7a3fc1') returning id into a;
    else
      select * into acc from public.accounts where id=a and user_id=u and kind='credit' for update;
      if not found then raise insufficient_privilege using message='Tarjeta no disponible.'; end if;
      if data->>'currency_code'<>acc.currency_code or coalesce(nullif(data->>'opening_debt','')::numeric,0)<>0 then
        raise check_violation using message='Una tarjeta existente conserva su moneda y su saldo.'; end if;
      select * into c from public.credit_card_configs where user_id=u and account_id=a;
      if found then
        if d is not null and d<>c.tracking_from then raise check_violation using message='El inicio del seguimiento no puede cambiarse.'; end if;
        d:=c.tracking_from;
      elsif d is null then raise check_violation using message='Elegí desde qué fecha seguir esta tarjeta.'; end if;
      update public.accounts set name=btrim(data->>'name') where id=a and user_id=u;
    end if;
    if coalesce(nullif(data->>'effective_on','')::date,today)>today then raise check_violation using message='La fecha del cambio de límite no puede ser futura.'; end if;
    insert into public.credit_card_configs(account_id,user_id,currency_code,bank,network,last_four,credit_limit,closing_day,due_day,tracking_from)
    values(a,u,data->>'currency_code',btrim(coalesce(data->>'bank','')),data->>'network',nullif(data->>'last_four',''),
      nullif(data->>'credit_limit','')::numeric,nullif(data->>'closing_day','')::smallint,nullif(data->>'due_day','')::smallint,d)
    on conflict(account_id) do update set bank=excluded.bank,network=excluded.network,last_four=excluded.last_four,
      credit_limit=excluded.credit_limit,closing_day=excluded.closing_day,due_day=excluded.due_day;
    res:=jsonb_build_object('account_id',a,'effective_on',coalesce(nullif(data->>'effective_on','')::date,today),'previous_limit',c.credit_limit);
  else
    if p_operation='reverse' then
      select * into pay from public.credit_card_payments where id=nullif(data->>'payment_id','')::uuid and user_id=u for update;
      if not found then raise insufficient_privilege using message='Pago no disponible.'; end if;
      if a is not null and a<>pay.account_id then raise check_violation; end if;
      a:=pay.account_id; statement:=pay.statement_id;
    end if;
    if statement is not null then
      select * into s from public.credit_card_statements where user_id=u and id=statement for update;
      if not found or (a is not null and a<>s.account_id) then raise insufficient_privilege using message='Resumen no disponible.'; end if;
      a:=s.account_id;
    end if;
    select * into c from public.credit_card_configs where user_id=u and account_id=a for update;
    if not found then raise insufficient_privilege using message='Tarjeta no disponible.'; end if;
    if p_operation in ('reconcile','payment','charge','reverse') and s.id is null then raise check_violation using message='Elegí un resumen.'; end if;
    if p_operation='close' then
      d:=(data->>'closing_date')::date; due:=(data->>'due_date')::date;
      select coalesce(max(closing_date)+1,c.tracking_from) into start_day from public.credit_card_statements where user_id=u and account_id=a;
      if d is null or not isfinite(d) or d>today or d<start_day or due is null or due<=d then raise check_violation using message='Revisá las fechas del cierre.'; end if;
      n:=public.credit_card_snapshot(u,a,d,null);
      insert into public.credit_card_statements(user_id,account_id,cycle_start,snapshot_close,snapshot_total,closing_date,due_date,recorded_total)
      values(u,a,start_day,d,n,d,due,n) returning id into statement;
      res:=jsonb_build_object('statement_id',statement);
    elsif p_operation='reconcile' then
      d:=coalesce(nullif(data->>'closing_date','')::date,s.closing_date);
      due:=coalesce(nullif(data->>'due_date','')::date,s.due_date);
      date_changed:=d<>s.closing_date;
      if d>today or not isfinite(d) or d<s.cycle_start or due<=d or
        (date_changed and exists(select from public.credit_card_statements where user_id=u and account_id=a and closing_date>s.closing_date)) or
        (date_changed and exists(select from public.credit_card_payments where statement_id=s.id and paid_on<=d)) then
        raise check_violation using message='La fecha real no puede superponer otro ciclo o un pago imputado.'; end if;
      n:=nullif(data->>'official_total','')::numeric;
      if n is null then raise check_violation using message='Falta el total oficial.'; end if;
      tstamp:=nullif(data->>'confirmed_at','')::timestamptz;
      if (nullif(data->>'confirmed_available','') is null)<>(tstamp is null) or (tstamp is not null and (not isfinite(tstamp) or tstamp>now())) then
        raise check_violation using message='El disponible confirmado requiere una referencia válida de fecha y hora.'; end if;
      update public.credit_card_statements set closing_date=d,due_date=due,official_total=n,
        recorded_total=case when date_changed then public.credit_card_snapshot(u,a,d,s.id) else s.recorded_total end,
        confirmed_available=coalesce(nullif(data->>'confirmed_available','')::numeric,s.confirmed_available),
        confirmed_at=coalesce(tstamp,s.confirmed_at) where id=s.id and user_id=u;
      res:=jsonb_build_object('statement_id',s.id,'previous_official',s.official_total,'previous_close',s.closing_date,'previous_due',s.due_date,'previous_recorded',s.recorded_total);
    elsif p_operation in ('purchase','refund','charge') then
      amt:=(data->>'amount')::numeric; d:=(data->>'posted_on')::date; category:=(data->>'category_id')::uuid;
      note:=nullif(btrim(data->>'note'),'');
      if amt is null or amt<=0 or d is null or not isfinite(d) or d>today or length(note)>240 or d<c.tracking_from then
        raise check_violation using message='Revisá el importe, la descripción y la fecha.'; end if;
      if p_operation='charge' and (d<s.cycle_start or d>s.closing_date) then
        raise check_violation using message='La fecha del cargo debe pertenecer al ciclo conciliado.'; end if;
      perform 1 from public.categories where user_id=u and id=category and kind=(case when p_operation='refund' then 'income' else 'expense' end) for key share;
      if not found then raise insufficient_privilege using message='Categoría no disponible.'; end if;
      tx:=gen_random_uuid();
      if p_operation='charge' then
        insert into public.credit_card_adjustments(id,user_id,account_id,statement_id,kind,amount,posted_on,transaction_id)
        values(p_request_id,u,a,s.id,data->>'kind',amt,d,tx);
      end if;
      insert into public.transactions(id,user_id,kind,account_id,category_id,currency_code,amount,occurred_at,note)
      values(tx,u,case when p_operation='refund' then 'income' else 'expense' end,a,category,c.currency_code,amt,(d+time '12:00') at time zone 'America/Argentina/Buenos_Aires',note);
      res:=jsonb_build_object('transaction_id',tx,'statement_id',statement);
    elsif p_operation='payment' then
      amt:=(data->>'amount')::numeric; d:=(data->>'paid_on')::date; source:=(data->>'source_account_id')::uuid;
      if amt is null or amt<=0 or d is null or not isfinite(d) or d<s.closing_date or d>today then raise check_violation using message='Importe o fecha de pago inválidos.'; end if;
      perform 1 from public.accounts where user_id=u and id=source and id<>a and kind<>'credit' and currency_code=c.currency_code for key share;
      if not found then raise insufficient_privilege using message='La cuenta de origen debe ser propia, no de crédito y de la misma moneda.'; end if;
      if exists(select from public.credit_card_statements later where later.user_id=u and later.account_id=a and later.closing_date>d) then
        raise check_violation using message='El pago no puede retroceder dentro de otro ciclo ya cerrado.'; end if;
      credited:=public.credit_card_applied_paid(s);
      select coalesce(sum(amount),0) into delta from public.credit_card_adjustments where user_id=u and statement_id=s.id;
      previous_due:=coalesce(s.official_total,s.recorded_total+delta)-credited;
      if previous_due<=0 then raise check_violation using message='El resumen ya está saldado.'; end if;
      if amt>previous_due and s.official_total is null then raise check_violation using message='Confirmá el total del banco antes de registrar un excedente.'; end if;
      if exists(select from public.account_balance_moves where user_id=u and request_id=p_request_id) then raise unique_violation using message='Identificador de pago usado.'; end if;
      insert into public.credit_card_posting_context values(txid_current(),u,a);
      pair:=public.move_account_balance(p_request_id,source,a,amt,amt,(d+time '12:00') at time zone 'America/Argentina/Buenos_Aires','Pago de tarjeta',null,null);
      delete from public.credit_card_posting_context where xid=txid_current();
      insert into public.credit_card_payments(id,user_id,account_id,source_account_id,statement_id,amount,paid_on,expense_id,income_id)
      values(p_request_id,u,a,source,s.id,amt,d,(pair->>'expense_id')::uuid,(pair->>'income_id')::uuid);
      res:=jsonb_build_object('payment_id',p_request_id,'statement_id',s.id);
    elsif p_operation='reverse' then
      if pay.reversed_at is not null then raise check_violation using message='El pago ya fue revertido.'; end if;
      if exists(select from public.account_balance_moves where user_id=u and request_id=p_request_id) then raise unique_violation using message='Identificador de reversión usado.'; end if;
      insert into public.credit_card_posting_context values(txid_current(),u,a);
      pair:=public.move_account_balance(p_request_id,a,pay.source_account_id,pay.amount,pay.amount,now(),'Reversión de pago de tarjeta',null,null);
      delete from public.credit_card_posting_context where xid=txid_current();
      update public.credit_card_payments set reversed_at=now(),reverse_expense_id=(pair->>'expense_id')::uuid,reverse_income_id=(pair->>'income_id')::uuid where user_id=u and id=pay.id;
      res:=jsonb_build_object('payment_id',pay.id,'statement_id',pay.statement_id);
    end if;
  end if;
  insert into public.credit_card_events(user_id,request_id,operation,account_id,payload,result) values(u,p_request_id,p_operation,a,data,res);
  return res;
end $$;
revoke all on function public.credit_card_command(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.credit_card_command(text,uuid,jsonb) to authenticated;

create or replace function public.reset_own_finance_data(p_mode text, p_confirmation text)
returns void language plpgsql security definer set search_path='' as $$
declare u text := auth.jwt()->>'sub';
begin
  if u is null or u = '' then raise insufficient_privilege; end if;
  if p_mode is null or p_mode not in ('movements', 'reset', 'delete_account') then raise check_violation; end if;
  if p_confirmation is distinct from (
    case p_mode
      when 'movements' then 'BORRAR MOVIMIENTOS'
      when 'reset' then 'EMPEZAR DE CERO'
      else 'ELIMINAR MI CUENTA'
    end
  ) then raise check_violation; end if;
  perform pg_advisory_xact_lock(hashtextextended(u, 0));
  delete from public.credit_card_payments where user_id = u;
  delete from public.credit_card_adjustments where user_id = u;
  delete from public.credit_card_statements where user_id = u;
  delete from public.credit_card_events where user_id = u and (p_mode <> 'movements' or operation <> 'configure');
  if p_mode <> 'movements' then delete from public.credit_card_configs where user_id=u; end if;
  delete from public.transactions where user_id = u;
  delete from public.account_balance_moves where user_id = u;
  delete from public.finance_bundle_batches where user_id = u;
  delete from public.finance_import_batches where user_id = u;
  if p_mode <> 'movements' then
    delete from public.fixed_expenses where user_id = u;
    delete from public.user_preferences where user_id = u;
    delete from public.savings_goals where user_id = u;
    delete from public.accounts where user_id = u;
    delete from public.categories where user_id = u;
    delete from public.account_methods where user_id = u;
    delete from public.account_template_preferences where user_id = u;
    delete from public.category_default_seeds where user_id = u;
  end if;
end;
$$;
revoke all on function public.reset_own_finance_data(text, text) from public, anon;
grant execute on function public.reset_own_finance_data(text, text) to authenticated;

notify pgrst,'reload schema';
