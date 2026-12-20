create table public.alert_inbox (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null check(length(owner_id) between 1 and 200),
  occurrence_key text not null check(length(occurrence_key) between 1 and 300),
  kind text not null check(kind in ('fixed_expense','statement')),
  source_id uuid not null,
  period_key date not null,
  due_date date not null,
  title text not null check(length(title) between 1 and 300),
  read_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(owner_id, occurrence_key)
);

create index alert_inbox_owner_due
  on public.alert_inbox(owner_id, due_date, resolved_at, read_at, created_at desc);

alter table public.alert_inbox enable row level security;
revoke all on public.alert_inbox from public, anon, authenticated;
grant select on public.alert_inbox to authenticated;
grant select, insert, update, delete on public.alert_inbox to service_role;

create policy alert_inbox_read_own
  on public.alert_inbox for select to authenticated
  using ((auth.jwt()->>'sub') = owner_id);


-- Resolve the same civil dates as the original push job, including explicit schedule overrides.
create function public.alert_inbox_occurrences(p_owner text,p_due date)
returns table(kind text,source_id uuid,period_key date,title text)
language sql stable security definer set search_path='' as $$
  with month_key as (select date_trunc('month',p_due::timestamp)::date as m),
  scheduled as (
    select f.id,case when f.frequency='weekly' then p_due else m end as period_key
    from public.fixed_expenses f cross join month_key where f.user_id=p_owner
      and m>=greatest(f.start_month,f.schedule_from)
      and (case when f.frequency='weekly' then extract(isodow from p_due)=f.due_weekday
          else p_due=least(m+f.due_day-1,(m+interval '1 month')::date-1)
            and (f.frequency='monthly' or extract(month from p_due)=f.due_month) end)
      and not exists(select 1 from public.fixed_expense_periods e where e.user_id=p_owner and e.expense_id=f.id
        and e.month=case when f.frequency='weekly' then p_due else m end)
    union
    select e.expense_id,e.month from public.fixed_expense_periods e where e.user_id=p_owner and e.due_date=p_due
  )

  select 'fixed_expense'::text,f.id,s.period_key,left(f.name,300)
  from scheduled s join public.fixed_expenses f on f.id=s.id and f.user_id=p_owner
  where not exists(select 1 from public.transactions t
    where t.user_id=p_owner and t.fixed_expense_id=s.id and t.fixed_month=s.period_key)
  union all
  select 'statement'::text,s.id,s.closing_date,left(a.name,300)
  from public.credit_card_statements s
  join public.accounts a on a.id=s.account_id and a.user_id=p_owner
  where s.user_id=p_owner and s.due_date=p_due
    and s.official_total is not null and s.official_total>coalesce((select sum(p.amount)
      from public.credit_card_payments p where p.user_id=p_owner and p.account_id=s.account_id
        and p.reversed_at is null and (p.statement_id=s.id or p.paid_on>s.closing_date
          or (p.paid_on=s.closing_date and p.created_at>s.created_at))),0)
$$;

create function public.alert_inbox_generate(
  p_owner text default null,
  p_today date default ((now() at time zone 'America/Argentina/Buenos_Aires')::date)
)
returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
  -- Serialize generation and reconciliation (including the one-user reconnect path).
  perform pg_advisory_xact_lock(hashtextextended('alert-inbox:generate',0));
  with owners as (
    select p_owner as owner_id where p_owner is not null
    union select user_id from public.fixed_expenses where p_owner is null
    union select user_id from public.credit_card_statements
      where p_owner is null and due_date between p_today and p_today+1
    union select user_id from public.fixed_expense_periods
      where p_owner is null and due_date between p_today and p_today+1
  )
  insert into public.alert_inbox(owner_id,occurrence_key,kind,source_id,period_key,due_date,title)
  select o.owner_id,x.kind||':'||x.source_id::text||
    case when x.kind='fixed_expense' then ':'||x.period_key::text else '' end,
    x.kind,x.source_id,x.period_key,d.day,x.title
  from owners o cross join (values (p_today),(p_today+1)) d(day)
  cross join lateral public.alert_inbox_occurrences(o.owner_id,d.day) x
  on conflict(owner_id,occurrence_key) do update
    set due_date=excluded.due_date, title=excluded.title, resolved_at=null, updated_at=now()
    where (alert_inbox.due_date,alert_inbox.title,alert_inbox.resolved_at)
      is distinct from (excluded.due_date,excluded.title,null::timestamptz);
  get diagnostics n=row_count;

  update public.alert_inbox a set resolved_at=now(),updated_at=now()
  where (p_owner is null or a.owner_id=p_owner) and a.resolved_at is null
    and (a.due_date < p_today-30 or not exists (
      select 1 from public.alert_inbox_occurrences(a.owner_id,a.due_date) x
      where x.kind=a.kind and x.source_id=a.source_id and x.period_key=a.period_key
    ));
  return n;
end $$;

-- Authenticated readers may refresh only themselves; the privileged writer is not exposed.
create function public.alert_inbox_refresh_own()
returns integer language plpgsql security definer set search_path='' as $$
declare owner text := nullif(auth.jwt()->>'sub','');
begin
  if owner is null then raise insufficient_privilege; end if;
  return public.alert_inbox_generate(owner);
end $$;

create function public.alert_inbox_mark_read(p_id uuid)
returns boolean language sql security definer set search_path='' as $$
  with changed as (
    update public.alert_inbox set read_at=coalesce(read_at,now())
    where id=p_id and owner_id=nullif(auth.jwt()->>'sub','') and resolved_at is null
    returning id
  ) select exists(select 1 from changed)
$$;

create function public.alert_inbox_push_due(p_owner text,p_due date)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.alert_inbox a
    join public.alert_inbox_occurrences(p_owner,p_due) x
      on x.kind=a.kind and x.source_id=a.source_id and x.period_key=a.period_key
    where a.owner_id=p_owner and a.due_date=p_due and a.resolved_at is null
  )
$$;
-- Buenos Aires 08:00-11:59, one generic notification per device/day.
create function public.alert_inbox_claim()
returns table(subscription_id uuid, day date, token uuid, attempt integer)
language plpgsql security invoker set search_path='' as $$
declare local_now timestamp := now() at time zone 'America/Argentina/Buenos_Aires';
today date := local_now::date;
begin
  if extract(hour from local_now) not between 8 and 11 then return; end if;
  delete from public.web_push_delivery where local_day<today-7;
  delete from public.web_push_rate where used_at<now()-interval '7 days';
  delete from public.web_push_subscriptions where expires_at<=now();
  insert into public.web_push_delivery(subscription_id,local_day)
    select s.id,today from public.web_push_subscriptions s
    where not exists(select 1 from public.web_push_delivery d where d.subscription_id=s.id and d.local_day=today)
      and public.alert_inbox_push_due(s.owner_id,today+1)
    order by s.id limit 200 on conflict do nothing;
  return query
  with rows as (
    select d.subscription_id,d.local_day from public.web_push_delivery d
    where d.local_day=today and d.next_at<=now() and not d.done and d.attempts<3
    order by d.next_at,d.subscription_id limit 15 for update skip locked
  )
  update public.web_push_delivery d set lease_id=gen_random_uuid(),attempts=d.attempts+1,next_at=now()+interval '10 minutes'
  from rows where d.subscription_id=rows.subscription_id and d.local_day=rows.local_day
  returning d.subscription_id,d.local_day,d.lease_id,d.attempts;
end $$;
create function public.alert_inbox_recheck(p_id uuid,p_day date,p_token uuid)
returns table(endpoint text,p256dh text,auth_secret text,owner_id text,session_id text)
language sql stable security invoker set search_path='' as $$
  select s.endpoint,s.p256dh,s.auth_secret,s.owner_id,s.session_id from public.web_push_subscriptions s
  join public.web_push_delivery d on d.subscription_id=s.id
  where s.id=p_id and d.local_day=p_day and d.lease_id=p_token and not d.done
    and d.next_at>now() and s.expires_at>now()
    and p_day=(now() at time zone 'America/Argentina/Buenos_Aires')::date
    and extract(hour from now() at time zone 'America/Argentina/Buenos_Aires') between 8 and 11
    and public.alert_inbox_push_due(s.owner_id,p_day+1)
$$;

revoke all on function public.alert_inbox_occurrences(text,date),public.alert_inbox_generate(text,date),
  public.alert_inbox_push_due(text,date),public.alert_inbox_claim(),public.alert_inbox_recheck(uuid,date,uuid),
  public.alert_inbox_refresh_own(),public.alert_inbox_mark_read(uuid) from public,anon,authenticated;
grant execute on function public.alert_inbox_generate(text,date),public.alert_inbox_push_due(text,date),public.alert_inbox_claim(),
  public.alert_inbox_recheck(uuid,date,uuid) to service_role;
grant execute on function public.alert_inbox_refresh_own(),public.alert_inbox_mark_read(uuid) to authenticated;
notify pgrst,'reload schema';
