-- Obsidian Finances | AI Financial Assistant (Etapa 1)
-- Adds assistant tables, RLS policies, read-only SQL analytics, hybrid semantic+lexical+typo search,
-- idempotent request claiming, atomic monthly budget reservation with stale-reservation recovery,
-- and 24h message retention.

create extension if not exists vector;

create or replace function public.assistant_fold(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select translate(
    lower(coalesce(p_text, '')),
    'áéíóúüñàèìòùâêîôûäëïö',
    'aeiouunaeiouaeiouaeio'
  );
$$;

revoke all on function public.assistant_fold(text) from public, anon;
grant execute on function public.assistant_fold(text) to authenticated, service_role;

-- Character-bigram Dice similarity (0..1) for typo tolerance without external extensions.
create or replace function public.assistant_bigram_similarity(p_a text, p_b text)
returns double precision
language sql
immutable
set search_path = ''
as $$
  with
    a as (select nullif(btrim(coalesce(p_a, '')), '') as s),
    b as (select nullif(btrim(coalesce(p_b, '')), '') as s),
    bg_a as (
      select distinct substr(a.s, i, 2) as bg
      from a, generate_series(1, greatest(length(a.s) - 1, 0)) as i
      where length(a.s) >= 2
    ),
    bg_b as (
      select distinct substr(b.s, i, 2) as bg
      from b, generate_series(1, greatest(length(b.s) - 1, 0)) as i
      where length(b.s) >= 2
    ),
    counts as (
      select
        (select count(*) from bg_a) as ca,
        (select count(*) from bg_b) as cb,
        (select count(*) from bg_a inner join bg_b using (bg)) as ci
    )
  select case
    when (select s from a) is null or (select s from b) is null then 0.0
    when (select s from a) = (select s from b) then 1.0
    when (select ca + cb from counts) = 0 then 0.0
    else (2.0 * (select ci from counts)) / (select ca + cb from counts)
  end;
$$;

revoke all on function public.assistant_bigram_similarity(text, text) from public, anon;
grant execute on function public.assistant_bigram_similarity(text, text) to authenticated, service_role;

-- Significant-word + typo-tolerant lexical match score (0..1).
create or replace function public.assistant_word_match(p_query text, p_target text)
returns double precision
language sql
immutable
set search_path = ''
as $$
  with
    q_raw as (
      select regexp_split_to_table(public.assistant_fold(p_query), '[^a-z0-9]+') as w
    ),
    q_sig as (
      select distinct w
      from q_raw
      where length(w) >= 3
        and w not in (
          'del','los','las','una','uno','unos','unas','con','por','para','como','voy',
          'mis','que','cual','cuanto','gaste','gasto','gastos','pague','pago','pagos',
          'compra','compras','sobre','esto','esta','este','ese','esa','todo','todos',
          'mes','ano','hoy','ayer','tengo','tuve','ver','dame','mostrame','busca','buscar'
        )
    ),
    q_words as (
      select w from q_sig
      union all
      select distinct w from q_raw
      where length(w) >= 2 and not exists (select 1 from q_sig)
    ),
    t_words as (
      select distinct w
      from (select regexp_split_to_table(public.assistant_fold(p_target), '[^a-z0-9]+') as w) s
      where length(w) >= 2
    ),
    scored as (
      select
        qw.w,
        coalesce(
          (
            select max(
              case
                when tw.w = qw.w then 1.0
                when length(qw.w) >= 4 and (tw.w like '%' || qw.w || '%' or (length(tw.w) >= 4 and qw.w like '%' || tw.w || '%')) then 0.92
                when length(qw.w) >= 4 and length(tw.w) >= 4 and abs(length(qw.w) - length(tw.w)) <= 2
                  then case
                    when public.assistant_bigram_similarity(qw.w, tw.w) >= 0.68
                      then public.assistant_bigram_similarity(qw.w, tw.w)
                    else 0.0
                  end
                else 0.0
              end
            )
            from t_words tw
          ),
          0.0
        ) as best_score
      from q_words qw
    )
  select case
    when not exists (select 1 from scored) then 0.0
    when (select count(*) filter (where best_score >= 0.68) from scored) = 0 then 0.0
    else coalesce((select avg(best_score) from scored), 0.0)
  end;
$$;

revoke all on function public.assistant_word_match(text, text) from public, anon;
grant execute on function public.assistant_word_match(text, text) to authenticated, service_role;

-- 1. Participants (enabled accounts + explicit consent)
create table public.assistant_participants (
  user_id text primary key,
  enabled boolean not null default true,
  consented_at timestamptz,
  consent_version text,
  monthly_budget_usd numeric(10, 6) not null default 1.000000 check (monthly_budget_usd > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.assistant_participants enable row level security;
revoke all on table public.assistant_participants from public, anon, authenticated;
grant select on table public.assistant_participants to authenticated;
grant select, insert, update, delete on table public.assistant_participants to service_role;

create policy assistant_participants_select on public.assistant_participants
  for select to authenticated
  using (user_id = (select auth.jwt()->>'sub'));

-- 2. Conversation messages (24h retention enforced in RLS + cleanup, deterministic seq ordering)
create table public.assistant_messages (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity not null,
  user_id text not null default (auth.jwt()->>'sub'),
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);

create index assistant_messages_user_created_seq_idx on public.assistant_messages (user_id, created_at desc, seq desc);
create index assistant_messages_expires_idx on public.assistant_messages (expires_at);

alter table public.assistant_messages enable row level security;
revoke all on table public.assistant_messages from public, anon, authenticated;
grant select, insert, delete on table public.assistant_messages to authenticated;
grant select, insert, update, delete on table public.assistant_messages to service_role;

create policy assistant_messages_select on public.assistant_messages
  for select to authenticated
  using (user_id = (select auth.jwt()->>'sub') and expires_at > now());

create policy assistant_messages_insert on public.assistant_messages
  for insert to authenticated
  with check (user_id = (select auth.jwt()->>'sub'));

create policy assistant_messages_delete on public.assistant_messages
  for delete to authenticated
  using (user_id = (select auth.jwt()->>'sub'));

-- 3. Idempotent client request journal (no response text/amounts stored; 24h cleanup; stale processing recovery)
create table public.assistant_requests (
  user_id text not null,
  request_id uuid not null,
  status text not null default 'processing' check (status in ('processing', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, request_id)
);

create index assistant_requests_created_idx on public.assistant_requests (created_at);

alter table public.assistant_requests enable row level security;
revoke all on table public.assistant_requests from public, anon, authenticated;
grant select, insert, update, delete on table public.assistant_requests to service_role;

create or replace function public.assistant_claim_request(
  p_user_id text,
  p_request_id uuid,
  p_stale_seconds integer default 120
)
returns table (
  claimed boolean,
  status text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.assistant_requests%rowtype;
begin
  if p_user_id is null or btrim(p_user_id) = '' or p_request_id is null then
    raise check_violation using message = 'Solicitud inválida.';
  end if;

  insert into public.assistant_requests (user_id, request_id, status)
  values (p_user_id, p_request_id, 'processing')
  on conflict (user_id, request_id) do nothing;

  if found then
    return query select true, 'processing'::text;
    return;
  end if;

  select *
    into v_row
    from public.assistant_requests
   where user_id = p_user_id
     and request_id = p_request_id
   for update;

  -- Allow reclaiming a stale 'processing' request (e.g. crashed process) without duplicating movements.
  if v_row.status = 'processing'
     and v_row.updated_at <= now() - make_interval(secs => greatest(coalesce(p_stale_seconds, 120), 1)) then
    update public.assistant_requests
       set updated_at = now()
     where user_id = p_user_id
       and request_id = p_request_id;
    return query select true, 'processing'::text;
    return;
  end if;

  return query select false, v_row.status;
end;
$$;

revoke all on function public.assistant_claim_request(text, uuid, integer) from public, anon, authenticated;
grant execute on function public.assistant_claim_request(text, uuid, integer) to service_role;

-- 4. Assistant operations (maps requestId -> transaction_id for 24h edit/undo & idempotency)
create table public.assistant_operations (
  request_id uuid primary key,
  user_id text not null,
  transaction_id uuid references public.transactions(id) on delete set null,
  operation text not null default 'create' check (operation in ('create', 'update', 'delete')),
  created_at timestamptz not null default now()
);

create index assistant_operations_user_created_idx on public.assistant_operations (user_id, created_at desc);
create index assistant_operations_user_tx_idx on public.assistant_operations (user_id, transaction_id);

alter table public.assistant_operations enable row level security;
revoke all on table public.assistant_operations from public, anon, authenticated;
grant select on table public.assistant_operations to authenticated;
grant select, insert, update, delete on table public.assistant_operations to service_role;

create policy assistant_operations_select on public.assistant_operations
  for select to authenticated
  using (user_id = (select auth.jwt()->>'sub'));

-- 5. Monthly usage & atomic budget reservation with stale reservation recovery (server-only writes)
create table public.assistant_usage (
  user_id text not null,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  prompt_tokens bigint not null default 0 check (prompt_tokens >= 0),
  completion_tokens bigint not null default 0 check (completion_tokens >= 0),
  total_tokens bigint not null default 0 check (total_tokens >= 0),
  cost_usd numeric(12, 6) not null default 0 check (cost_usd >= 0),
  reserved_usd numeric(12, 6) not null default 0 check (reserved_usd >= 0),
  requests_count integer not null default 0 check (requests_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, month)
);

alter table public.assistant_usage enable row level security;
revoke all on table public.assistant_usage from public, anon, authenticated;
grant select on table public.assistant_usage to authenticated;
grant select, insert, update, delete on table public.assistant_usage to service_role;

create policy assistant_usage_select on public.assistant_usage
  for select to authenticated
  using (user_id = (select auth.jwt()->>'sub'));

create table public.assistant_budget_reservations (
  reservation_id uuid primary key default gen_random_uuid(),
  user_id text not null,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  amount_usd numeric(12, 6) not null check (amount_usd >= 0),
  created_at timestamptz not null default now()
);

create index assistant_budget_reservations_user_month_idx on public.assistant_budget_reservations (user_id, month, created_at);

alter table public.assistant_budget_reservations enable row level security;
revoke all on table public.assistant_budget_reservations from public, anon, authenticated;
grant select, insert, update, delete on table public.assistant_budget_reservations to service_role;

-- 6. Semantic embeddings (vector(1024), model, hash, cascading origin FKs)
create table public.assistant_embeddings (
  id uuid primary key default gen_random_uuid(),
  user_id text not null default (auth.jwt()->>'sub'),
  source_type text not null check (source_type in ('transaction', 'goal', 'fixed_expense')),
  source_id uuid not null,
  transaction_id uuid references public.transactions(id) on delete cascade,
  goal_id uuid references public.savings_goals(id) on delete cascade,
  fixed_expense_id uuid references public.fixed_expenses(id) on delete cascade,
  model text not null,
  content_hash text not null,
  content_text text not null,
  embedding vector(1024) not null,
  updated_at timestamptz not null default now(),
  unique (user_id, source_type, source_id),
  constraint assistant_embeddings_origin_check check (
    (source_type = 'transaction' and transaction_id = source_id and goal_id is null and fixed_expense_id is null)
    or (source_type = 'goal' and goal_id = source_id and transaction_id is null and fixed_expense_id is null)
    or (source_type = 'fixed_expense' and fixed_expense_id = source_id and transaction_id is null and goal_id is null)
  )
);

create index assistant_embeddings_user_type_idx on public.assistant_embeddings (user_id, source_type);

alter table public.assistant_embeddings enable row level security;
revoke all on table public.assistant_embeddings from public, anon, authenticated;
grant select, insert, update, delete on table public.assistant_embeddings to authenticated;
grant select, insert, update, delete on table public.assistant_embeddings to service_role;

create policy assistant_embeddings_select on public.assistant_embeddings
  for select to authenticated
  using (user_id = (select auth.jwt()->>'sub'));

create policy assistant_embeddings_insert on public.assistant_embeddings
  for insert to authenticated
  with check (user_id = (select auth.jwt()->>'sub'));

create policy assistant_embeddings_update on public.assistant_embeddings
  for update to authenticated
  using (user_id = (select auth.jwt()->>'sub'))
  with check (user_id = (select auth.jwt()->>'sub'));

create policy assistant_embeddings_delete on public.assistant_embeddings
  for delete to authenticated
  using (user_id = (select auth.jwt()->>'sub'));

-- 7. Read-only SQL balances matching calculateBalances()
create or replace function public.assistant_balances()
returns table (
  account_id uuid,
  name text,
  kind text,
  currency_code text,
  opening_balance text,
  balance text
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    a.id as account_id,
    a.name,
    a.kind,
    a.currency_code,
    a.opening_balance::numeric(20, 2)::text as opening_balance,
    (
      a.opening_balance + coalesce(
        (
          select sum(
            case
              when t.kind = 'income' and t.account_id = a.id then t.amount
              when t.kind = 'expense' and t.account_id = a.id then -t.amount
              when t.kind = 'transfer' and t.account_id = a.id then -t.amount
              when t.kind = 'transfer' and t.transfer_account_id = a.id then t.amount
              else 0
            end
          )
          from public.transactions t
          where t.user_id = a.user_id
            and t.currency_code = a.currency_code
            and t.kind in ('income', 'expense', 'transfer')
            and (t.account_id = a.id or t.transfer_account_id = a.id)
        ),
        0
      )
    )::numeric(20, 2)::text as balance
  from public.accounts a
  where a.user_id = (select auth.jwt()->>'sub')
  order by a.created_at desc, a.id asc;
$$;

revoke all on function public.assistant_balances() from public, anon;
grant execute on function public.assistant_balances() to authenticated;

-- 8. Read-only SQL aggregations matching Inicio totals (no dynamic SQL, ARS/USD separated)
create or replace function public.assistant_aggregate(
  p_measure text,
  p_kind text,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_category_ids uuid[] default null,
  p_account_ids uuid[] default null,
  p_currency text default null,
  p_note_query text default null,
  p_transaction_ids uuid[] default null,
  p_group_by text default 'ninguno'
)
returns table (
  currency_code text,
  group_key text,
  group_label text,
  movement_count bigint,
  value text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_user text := auth.jwt()->>'sub';
  v_group text := coalesce(nullif(btrim(p_group_by), ''), 'ninguno');
  v_note text := nullif(public.assistant_fold(btrim(coalesce(p_note_query, ''))), '');
begin
  if v_user is null or btrim(v_user) = '' then
    raise insufficient_privilege using message = 'Sesión requerida.';
  end if;

  if p_measure not in ('suma', 'promedio', 'cantidad', 'maximo', 'minimo') then
    raise check_violation using message = 'Medida no permitida.';
  end if;

  if p_kind not in ('expense', 'income') then
    raise check_violation using message = 'Tipo no permitido.';
  end if;

  if v_group not in ('ninguno', 'dia', 'mes', 'categoria', 'cuenta') then
    raise check_violation using message = 'Agrupación no permitida.';
  end if;

  if p_currency is not null and p_currency not in ('ARS', 'USD') then
    raise check_violation using message = 'Moneda no permitida.';
  end if;

  return query
  with filtered as (
    select
      t.id,
      t.currency_code,
      t.amount,
      t.occurred_at,
      t.category_id,
      t.account_id,
      c.name as category_name,
      a.name as account_name
    from public.transactions t
    left join public.categories c
      on c.id = t.category_id and c.user_id = t.user_id
    left join public.accounts a
      on a.id = t.account_id and a.user_id = t.user_id
    where t.user_id = v_user
      and t.kind = p_kind
      and (p_from is null or t.occurred_at >= p_from)
      and (p_to is null or t.occurred_at < p_to)
      and (p_category_ids is null or t.category_id = any(p_category_ids))
      and (p_account_ids is null or t.account_id = any(p_account_ids))
      and (p_currency is null or t.currency_code = p_currency)
      and (p_transaction_ids is null or t.id = any(p_transaction_ids))
      and (v_note is null or public.assistant_fold(coalesce(t.note, '')) like '%' || v_note || '%')
  ),
  grouped as (
    select
      f.currency_code,
      case v_group
        when 'ninguno' then null
        when 'dia' then to_char(f.occurred_at at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD')
        when 'mes' then to_char(f.occurred_at at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM')
        when 'categoria' then coalesce(f.category_id::text, 'sin-categoria')
        when 'cuenta' then coalesce(f.account_id::text, 'sin-cuenta')
      end as grp_key,
      case v_group
        when 'ninguno' then null
        when 'dia' then to_char(f.occurred_at at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD')
        when 'mes' then to_char(f.occurred_at at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM')
        when 'categoria' then coalesce(f.category_name, 'Sin categoría')
        when 'cuenta' then coalesce(f.account_name, 'Sin método')
      end as grp_label,
      count(*)::bigint as mov_count,
      case p_measure
        when 'suma' then coalesce(sum(f.amount), 0)::numeric(20, 2)
        when 'promedio' then coalesce(round(avg(f.amount), 2), 0)::numeric(20, 2)
        when 'cantidad' then count(*)::numeric(20, 2)
        when 'maximo' then coalesce(max(f.amount), 0)::numeric(20, 2)
        when 'minimo' then coalesce(min(f.amount), 0)::numeric(20, 2)
      end as agg_val
    from filtered f
    group by 1, 2, 3
  )
  select
    g.currency_code,
    g.grp_key as group_key,
    g.grp_label as group_label,
    g.mov_count as movement_count,
    g.agg_val::text as value
  from grouped g
  order by
    g.currency_code asc,
    case when v_group in ('dia', 'mes') then g.grp_key end asc,
    case when v_group not in ('dia', 'mes') then g.agg_val end desc,
    g.grp_label asc nulls last;
end;
$$;

revoke all on function public.assistant_aggregate(text, text, timestamptz, timestamptz, uuid[], uuid[], text, text, uuid[], text) from public, anon;
grant execute on function public.assistant_aggregate(text, text, timestamptz, timestamptz, uuid[], uuid[], text, text, uuid[], text) to authenticated;

-- 9. Hybrid semantic + significant-word/typo lexical search (exact cosine similarity, security invoker)
create or replace function public.assistant_search(
  p_query_text text,
  p_query_embedding vector(1024) default null,
  p_source_type text default 'transaction',
  p_kind text default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_account_id uuid default null,
  p_min_similarity double precision default 0.50,
  p_limit integer default 50
)
returns table (
  source_type text,
  source_id uuid,
  content_text text,
  similarity double precision,
  lexical_match boolean,
  score double precision
)
language plpgsql
stable
security invoker
set search_path = public, extensions
as $$
declare
  v_user text := auth.jwt()->>'sub';
  v_query text := nullif(btrim(coalesce(p_query_text, '')), '');
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  if v_user is null or btrim(v_user) = '' then
    raise insufficient_privilege using message = 'Sesión requerida.';
  end if;

  if p_source_type not in ('transaction', 'goal', 'fixed_expense') then
    raise check_violation using message = 'Origen de búsqueda no permitido.';
  end if;

  if p_kind is not null and p_kind not in ('expense', 'income') then
    raise check_violation using message = 'Tipo no permitido.';
  end if;

  if p_source_type = 'transaction' then
    return query
    with base as (
      select
        'transaction'::text as src_type,
        t.id as src_id,
        coalesce(e.content_text, trim(both ' · ' from concat_ws(' · ', nullif(btrim(coalesce(t.note, '')), ''), c.name))) as txt,
        case
          when p_query_embedding is not null and e.embedding is not null
            then (1.0 - (e.embedding <=> p_query_embedding))::double precision
          else 0.0::double precision
        end as sim,
        case
          when v_query is null then 0.0::double precision
          else public.assistant_word_match(v_query, coalesce(t.note, '') || ' ' || coalesce(c.name, ''))
        end as lex_score
      from public.transactions t
      left join public.categories c
        on c.id = t.category_id and c.user_id = t.user_id
      left join public.assistant_embeddings e
        on e.user_id = t.user_id and e.source_type = 'transaction' and e.source_id = t.id
      where t.user_id = v_user
        and t.kind in ('income', 'expense')
        and (p_kind is null or t.kind = p_kind)
        and (p_from is null or t.occurred_at >= p_from)
        and (p_to is null or t.occurred_at < p_to)
        and (p_account_id is null or t.account_id = p_account_id)
    )
    select
      b.src_type as source_type,
      b.src_id as source_id,
      b.txt as content_text,
      b.sim as similarity,
      (b.lex_score >= 0.50) as lexical_match,
      (b.lex_score * 0.45 + b.sim)::double precision as score
    from base b
    where (b.lex_score >= 0.50) or (p_query_embedding is not null and b.sim >= p_min_similarity)
    order by score desc, b.sim desc
    limit v_limit;
  elsif p_source_type = 'goal' then
    return query
    with base as (
      select
        'goal'::text as src_type,
        g.id as src_id,
        g.name as txt,
        case
          when p_query_embedding is not null and e.embedding is not null
            then (1.0 - (e.embedding <=> p_query_embedding))::double precision
          else 0.0::double precision
        end as sim,
        case
          when v_query is null then 0.0::double precision
          else public.assistant_word_match(v_query, g.name)
        end as lex_score
      from public.savings_goals g
      left join public.assistant_embeddings e
        on e.user_id = g.user_id and e.source_type = 'goal' and e.source_id = g.id
      where g.user_id = v_user
    )
    select
      b.src_type,
      b.src_id,
      b.txt,
      b.sim,
      (b.lex_score >= 0.50) as lexical_match,
      (b.lex_score * 0.45 + b.sim)::double precision as score
    from base b
    where (b.lex_score >= 0.50) or (p_query_embedding is not null and b.sim >= p_min_similarity)
    order by score desc, b.sim desc
    limit v_limit;
  else
    return query
    with base as (
      select
        'fixed_expense'::text as src_type,
        fx.id as src_id,
        fx.name as txt,
        case
          when p_query_embedding is not null and e.embedding is not null
            then (1.0 - (e.embedding <=> p_query_embedding))::double precision
          else 0.0::double precision
        end as sim,
        case
          when v_query is null then 0.0::double precision
          else public.assistant_word_match(v_query, fx.name)
        end as lex_score
      from public.fixed_expenses fx
      left join public.assistant_embeddings e
        on e.user_id = fx.user_id and e.source_type = 'fixed_expense' and e.source_id = fx.id
      where fx.user_id = v_user
    )
    select
      b.src_type,
      b.src_id,
      b.txt,
      b.sim,
      (b.lex_score >= 0.50) as lexical_match,
      (b.lex_score * 0.45 + b.sim)::double precision as score
    from base b
    where (b.lex_score >= 0.50) or (p_query_embedding is not null and b.sim >= p_min_similarity)
    order by score desc, b.sim desc
    limit v_limit;
  end if;
end;
$$;

revoke all on function public.assistant_search(text, vector, text, text, timestamptz, timestamptz, uuid, double precision, integer) from public, anon;
grant execute on function public.assistant_search(text, vector, text, text, timestamptz, timestamptz, uuid, double precision, integer) to authenticated;

-- 10. Atomic monthly budget reservation and settlement with stale-reservation expiration (service_role only)
create or replace function public.assistant_reserve_budget(
  p_user_id text,
  p_month text,
  p_reserve_usd numeric,
  p_limit_usd numeric default 1.000000,
  p_reservation_id uuid default null,
  p_stale_seconds integer default 300
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.assistant_usage%rowtype;
  v_active_reserved numeric(12, 6);
  v_res_id uuid := coalesce(p_reservation_id, gen_random_uuid());
begin
  if p_user_id is null or btrim(p_user_id) = '' then
    raise check_violation using message = 'Usuario inválido.';
  end if;
  if p_reserve_usd is null or p_reserve_usd < 0 then
    raise check_violation using message = 'Reserva inválida.';
  end if;

  insert into public.assistant_usage (user_id, month)
  values (p_user_id, p_month)
  on conflict (user_id, month) do nothing;

  select *
    into v_row
    from public.assistant_usage
   where user_id = p_user_id
     and month = p_month
   for update;

  -- Release stale reservations left behind by crashed processes.
  delete from public.assistant_budget_reservations
   where user_id = p_user_id
     and month = p_month
     and created_at < now() - make_interval(secs => greatest(coalesce(p_stale_seconds, 300), 1));

  select coalesce(sum(amount_usd), 0)::numeric(12, 6)
    into v_active_reserved
    from public.assistant_budget_reservations
   where user_id = p_user_id
     and month = p_month;

  if v_row.cost_usd + v_active_reserved + p_reserve_usd > p_limit_usd then
    update public.assistant_usage
       set reserved_usd = v_active_reserved,
           updated_at = now()
     where user_id = p_user_id
       and month = p_month;
    return false;
  end if;

  insert into public.assistant_budget_reservations (reservation_id, user_id, month, amount_usd)
  values (v_res_id, p_user_id, p_month, p_reserve_usd)
  on conflict (reservation_id) do nothing;

  select coalesce(sum(amount_usd), 0)::numeric(12, 6)
    into v_active_reserved
    from public.assistant_budget_reservations
   where user_id = p_user_id
     and month = p_month;

  update public.assistant_usage
     set reserved_usd = v_active_reserved,
         updated_at = now()
   where user_id = p_user_id
     and month = p_month;

  return true;
end;
$$;

revoke all on function public.assistant_reserve_budget(text, text, numeric, numeric, uuid, integer) from public, anon, authenticated;
grant execute on function public.assistant_reserve_budget(text, text, numeric, numeric, uuid, integer) to service_role;

create or replace function public.assistant_settle_budget(
  p_user_id text,
  p_month text,
  p_reserved_usd numeric,
  p_actual_cost_usd numeric,
  p_prompt_tokens bigint default 0,
  p_completion_tokens bigint default 0,
  p_total_tokens bigint default 0,
  p_reservation_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_active_reserved numeric(12, 6);
begin
  insert into public.assistant_usage (user_id, month)
  values (p_user_id, p_month)
  on conflict (user_id, month) do nothing;

  perform 1
    from public.assistant_usage
   where user_id = p_user_id
     and month = p_month
   for update;

  if p_reservation_id is not null then
    delete from public.assistant_budget_reservations
     where reservation_id = p_reservation_id;
  elsif coalesce(p_reserved_usd, 0) > 0 then
    -- Fallback for callers without reservation_id: remove one matching reservation if present.
    delete from public.assistant_budget_reservations
     where reservation_id = (
       select reservation_id
         from public.assistant_budget_reservations
        where user_id = p_user_id
          and month = p_month
          and amount_usd = p_reserved_usd
        order by created_at asc
        limit 1
     );
  end if;

  select coalesce(sum(amount_usd), 0)::numeric(12, 6)
    into v_active_reserved
    from public.assistant_budget_reservations
   where user_id = p_user_id
     and month = p_month;

  update public.assistant_usage
     set reserved_usd = v_active_reserved,
         cost_usd = cost_usd + greatest(0, coalesce(p_actual_cost_usd, 0)),
         prompt_tokens = prompt_tokens + greatest(0, coalesce(p_prompt_tokens, 0)),
         completion_tokens = completion_tokens + greatest(0, coalesce(p_completion_tokens, 0)),
         total_tokens = total_tokens + greatest(0, coalesce(p_total_tokens, 0)),
         requests_count = requests_count + 1,
         updated_at = now()
   where user_id = p_user_id
     and month = p_month;
end;
$$;

revoke all on function public.assistant_settle_budget(text, text, numeric, numeric, bigint, bigint, bigint, uuid) from public, anon, authenticated;
grant execute on function public.assistant_settle_budget(text, text, numeric, numeric, bigint, bigint, bigint, uuid) to service_role;

-- 11. Cleanup expired messages & requests (>24h): global + per-user + pg_cron hourly schedule with explicit notice
create or replace function public.assistant_cleanup_expired_messages()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  delete from public.assistant_messages
   where expires_at <= now();
  get diagnostics v_deleted = row_count;

  delete from public.assistant_requests
   where created_at <= now() - interval '24 hours';

  return v_deleted;
end;
$$;

revoke all on function public.assistant_cleanup_expired_messages() from public, anon, authenticated;
grant execute on function public.assistant_cleanup_expired_messages() to service_role;

create or replace function public.assistant_cleanup_user_expired_messages(p_user_id text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  delete from public.assistant_messages
   where user_id = p_user_id
     and expires_at <= now();
  get diagnostics v_deleted = row_count;

  delete from public.assistant_requests
   where user_id = p_user_id
     and created_at <= now() - interval '24 hours';

  return v_deleted;
end;
$$;

revoke all on function public.assistant_cleanup_user_expired_messages(text) from public, anon, authenticated;
grant execute on function public.assistant_cleanup_user_expired_messages(text) to service_role;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
    exception
      when others then
        raise notice 'pg_cron no está disponible en este entorno (%); la limpieza de mensajes vencidos (>24h) se ejecutará en cada uso del asistente.', sqlerrm;
    end;
  end if;

  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.schedule(
        'assistant_cleanup_messages_hourly',
        '0 * * * *',
        'select public.assistant_cleanup_expired_messages();'
      );
    exception
      when others then
        raise warning 'No se pudo programar la limpieza horaria en pg_cron (%). La limpieza por usuario en cada uso permanece activa.', sqlerrm;
    end;
  end if;
end;
$$;
