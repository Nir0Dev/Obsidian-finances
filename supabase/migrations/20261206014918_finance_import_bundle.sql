create table public.finance_bundle_batches (
 user_id text not null default (auth.jwt()->>'sub'), id uuid not null,
 payload_hash text not null, movement_count integer not null check (movement_count between 0 and 1000),
 primary key(user_id,id)
);
alter table public.finance_bundle_batches enable row level security;
revoke all on public.finance_bundle_batches from public, anon;
grant select, insert on public.finance_bundle_batches to authenticated;
create policy bundle_select on public.finance_bundle_batches for select to authenticated using (user_id=(select auth.jwt()->>'sub'));
create policy bundle_insert on public.finance_bundle_batches for insert to authenticated with check (user_id=(select auth.jwt()->>'sub'));

create function public.import_finance_bundle(p_batch_id uuid, p_rows jsonb, p_accounts jsonb, p_categories jsonb, p_skip_duplicates boolean default true)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 u text := auth.jwt()->>'sub'; h text; previous public.finance_bundle_batches%rowtype;
 r jsonb; a jsonb; c jsonb; target uuid; ids jsonb := '{}'; prepared jsonb := '[]';
 m jsonb; duplicate_found boolean; n integer;
begin
 if u is null or u='' then raise insufficient_privilege; end if;
 if p_batch_id is null or jsonb_typeof(p_rows) is distinct from 'array'
 or jsonb_typeof(p_accounts) is distinct from 'array' or jsonb_typeof(p_categories) is distinct from 'array' then raise check_violation; end if;
 if jsonb_array_length(p_rows) not between 1 and 1000 or jsonb_array_length(p_accounts)>2000
 or jsonb_array_length(p_categories)>1000 or octet_length(jsonb_build_array(p_rows,p_accounts,p_categories)::text)>3000000 then raise check_violation; end if;
 perform pg_advisory_xact_lock(hashtextextended(u,0));
 h := encode(sha256(convert_to(jsonb_build_array(p_rows,p_accounts,p_categories,p_skip_duplicates)::text,'UTF8')),'hex');
 select * into previous from public.finance_bundle_batches where user_id=u and id=p_batch_id;
 if found then
   if previous.payload_hash<>h then raise unique_violation using message='Batch content changed'; end if;
   return jsonb_build_object('count',previous.movement_count,'already_saved',true);
 end if;
 for a in select value from jsonb_array_elements(p_accounts) loop
   if length(btrim(a->>'name')) not between 1 and 120 or a->>'name' is null
   or a->>'currency_code' is null or a->>'currency_code' not in ('ARS','USD')
   or a->>'kind' is distinct from 'other' or (a->>'id') is null then raise check_violation; end if;
   if exists(select 1 from public.accounts where id=(a->>'id')::uuid) then raise check_violation; end if;
   if (select count(*) from public.accounts where user_id=u and lower(btrim(name))=lower(btrim(a->>'name')) and currency_code=a->>'currency_code')>1 then raise check_violation; end if;
   select id into target from public.accounts where user_id=u and lower(btrim(name))=lower(btrim(a->>'name')) and currency_code=a->>'currency_code';
   if not found then
     target := (a->>'id')::uuid;
     insert into public.accounts(id,user_id,name,kind,currency_code,opening_balance) values(target,u,btrim(a->>'name'),'other',a->>'currency_code',0);
   end if;
   ids := ids || jsonb_build_object(a->>'id',target);
 end loop;
 for c in select value from jsonb_array_elements(p_categories) loop
   if c->>'name' is null or length(btrim(c->>'name')) not between 1 and 120
   or c->>'kind' is null or c->>'kind' not in ('income','expense') or c->>'id' is null then raise check_violation; end if;
   if exists(select 1 from public.categories where id=(c->>'id')::uuid) then raise check_violation; end if;
   if (select count(*) from public.categories where user_id=u and lower(btrim(name))=lower(btrim(c->>'name')) and kind=c->>'kind')>1 then raise check_violation; end if;
   select id into target from public.categories where user_id=u and lower(btrim(name))=lower(btrim(c->>'name')) and kind=c->>'kind';
   if not found then
     target := (c->>'id')::uuid;
     insert into public.categories(id,user_id,name,kind) values(target,u,btrim(c->>'name'),c->>'kind');
   end if;
   ids := ids || jsonb_build_object(c->>'id',target);
 end loop;
 for r in select value from jsonb_array_elements(p_rows) loop
   if r->>'date' !~ '^\d{4}-\d{2}-\d{2}$' or r->>'date' is null then raise check_violation; end if;
   m := jsonb_build_object('kind',r->>'kind','account_id',coalesce(ids->> (r->>'account'),r->>'account'),
     'transfer_account_id',nullif(coalesce(ids->>(r->>'destination'),r->>'destination'),''),
     'category_id',nullif(coalesce(ids->>(r->>'category'),r->>'category'),''),
     'currency_code',r->>'currency','amount',r->>'amount','occurred_at',(r->>'date')||'T12:00:00-03:00',
     'note',nullif(btrim(r->>'description'),''));
   -- Validate references and fields even if the row might be skipped as a duplicate.
   if not exists(select 1 from public.accounts where user_id=u and id=(m->>'account_id')::uuid and currency_code=m->>'currency_code') then raise insufficient_privilege; end if;
   select exists(select 1 from public.transactions t where t.user_id=u and t.kind=m->>'kind'
     and t.account_id=(m->>'account_id')::uuid and t.transfer_account_id is not distinct from (m->>'transfer_account_id')::uuid
     and t.category_id is not distinct from (m->>'category_id')::uuid and t.currency_code=m->>'currency_code'
     and t.amount=(m->>'amount')::numeric and (t.occurred_at at time zone 'America/Argentina/Buenos_Aires')::date=(r->>'date')::date
     and nullif(btrim(t.note),'') is not distinct from (m->>'note')) into duplicate_found;
   if coalesce(p_skip_duplicates,true) and (duplicate_found or prepared @> jsonb_build_array(m)) then continue; end if;
   prepared := prepared || jsonb_build_array(m);
 end loop;
 n := jsonb_array_length(prepared);
 if n>0 then perform public.import_finance_movements(p_batch_id,prepared,true); end if;
 insert into public.finance_bundle_batches values(u,p_batch_id,h,n);
 return jsonb_build_object('count',n,'already_saved',false);
end;
$$;
revoke all on function public.import_finance_bundle(uuid,jsonb,jsonb,jsonb,boolean) from public,anon;
grant execute on function public.import_finance_bundle(uuid,jsonb,jsonb,jsonb,boolean) to authenticated;
