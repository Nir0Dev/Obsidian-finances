create table public.web_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null check(length(owner_id) between 1 and 200),
  session_id text not null check(length(session_id) between 1 and 200),
  endpoint text unique not null check(length(endpoint) between 1 and 2048),
  p256dh text not null check(length(p256dh)=87),
  auth_secret text not null check(length(auth_secret)=22),
  expires_at timestamptz not null,
  refreshed_at timestamptz not null default now()
);
create index web_push_subs_owner on public.web_push_subscriptions(owner_id);
create table public.web_push_rate (
  owner_id text not null, action text not null, used_at timestamptz not null,
  primary key(owner_id,action)
);
create table public.web_push_delivery (
  subscription_id uuid references public.web_push_subscriptions on delete cascade,
  local_day date not null,
  attempts integer not null default 0 check(attempts between 0 and 3),
  next_at timestamptz not null default now(),
  lease_id uuid,
  done boolean not null default false,
  primary key(subscription_id,local_day)
);
do $$
declare t text;
begin
  foreach t in array array['web_push_subscriptions','web_push_rate','web_push_delivery'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    execute format('grant select,insert,update,delete on public.%I to service_role',t);
  end loop;
end $$;

create function public.web_push_bind(p_owner text,p_session text,p_endpoint text,p_p256dh text,p_auth text,p_expire timestamptz)
returns uuid language plpgsql security invoker set search_path='' as $$
declare sid uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('web-push:'||p_owner,0));
  delete from public.web_push_subscriptions where owner_id=p_owner and expires_at<=now();
  select id into sid from public.web_push_subscriptions where owner_id=p_owner and endpoint=p_endpoint;
  if sid is null and (select count(*) from public.web_push_subscriptions where owner_id=p_owner)>=8 then
    raise check_violation using message='Device limit';
  end if;
  insert into public.web_push_subscriptions(owner_id,session_id,endpoint,p256dh,auth_secret,expires_at)
    values(p_owner,p_session,p_endpoint,p_p256dh,p_auth,p_expire)
  on conflict(endpoint) do update
    set session_id=excluded.session_id,expires_at=excluded.expires_at,refreshed_at=now()
    where web_push_subscriptions.owner_id=p_owner
      and web_push_subscriptions.p256dh=p_p256dh and web_push_subscriptions.auth_secret=p_auth
  returning id into sid;
  return sid;
end $$;
create function public.web_push_allow(p_owner text,p_action text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare allowed boolean;
begin
  if p_action not in ('subscribe','test') then return false; end if;
  insert into public.web_push_rate values(p_owner,p_action,now())
  on conflict(owner_id,action) do update set used_at=now()
    where web_push_rate.used_at<=now()-case when p_action='test' then interval '2 minutes' else interval '4 seconds' end
  returning true into allowed;
  return coalesce(allowed,false);
end $$;

-- Include existing periods with schedule exceptions and derive missing periods without
-- writing any financial records. A payment at the current day always cancels eligibility.
create function public.web_push_due(p_owner text,p_due date)
returns boolean language sql stable security definer set search_path='' as $$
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
  select exists(select 1 from scheduled s where not exists(select 1 from public.transactions t
    where t.user_id=p_owner and t.fixed_expense_id=s.id and t.fixed_month=s.period_key))
  or exists(select 1 from public.credit_card_statements s where s.user_id=p_owner and s.due_date=p_due
    and s.official_total is not null and s.official_total>coalesce((select sum(p.amount)
      from public.credit_card_payments p where p.user_id=p_owner and p.account_id=s.account_id
        and p.reversed_at is null and (p.statement_id=s.id or p.paid_on>s.closing_date
          or (p.paid_on=s.closing_date and p.created_at>s.created_at))),0))
$$;

-- Buenos Aires 08:00-11:59, one generic notification per device/day.
create function public.web_push_claim()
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
      and public.web_push_due(s.owner_id,today+1)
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
create function public.web_push_recheck(p_id uuid,p_day date,p_token uuid)
returns table(endpoint text,p256dh text,auth_secret text,owner_id text,session_id text)
language sql stable security invoker set search_path='' as $$
  select s.endpoint,s.p256dh,s.auth_secret,s.owner_id,s.session_id from public.web_push_subscriptions s
  join public.web_push_delivery d on d.subscription_id=s.id
  where s.id=p_id and d.local_day=p_day and d.lease_id=p_token and not d.done
    and d.next_at>now() and s.expires_at>now()
    and p_day=(now() at time zone 'America/Argentina/Buenos_Aires')::date
    and extract(hour from now() at time zone 'America/Argentina/Buenos_Aires') between 8 and 11
    and public.web_push_due(s.owner_id,p_day+1)
$$;
revoke all on function public.web_push_bind(text,text,text,text,text,timestamptz),public.web_push_allow(text,text),
  public.web_push_due(text,date),public.web_push_claim(),public.web_push_recheck(uuid,date,uuid) from public,anon,authenticated;
grant execute on function public.web_push_bind(text,text,text,text,text,timestamptz),public.web_push_allow(text,text),
  public.web_push_due(text,date),public.web_push_claim(),public.web_push_recheck(uuid,date,uuid) to service_role;
notify pgrst,'reload schema';