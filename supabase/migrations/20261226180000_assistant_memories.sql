-- Obsidian Finances | Assistant Per-User Memories
-- Stores user-confirmed preferences (category rules by merchant, default account by currency,
-- and concept movement selections) strictly isolated per user with RLS and cascading FKs.

create table public.assistant_memories (
  id uuid primary key default gen_random_uuid(),
  user_id text not null default (auth.jwt()->>'sub'),
  memory_type text not null check (memory_type in ('category_rule', 'default_account', 'concept_choice')),
  merchant_key text,
  merchant_label text,
  kind text check (kind in ('expense', 'income')),
  category_id uuid,
  account_id uuid,
  currency_code text check (currency_code in ('ARS', 'USD')),
  concept_key text,
  concept_label text,
  transaction_id uuid references public.transactions(id) on delete cascade,
  included boolean,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint assistant_memories_category_fkey
    foreign key (user_id, category_id, kind)
    references public.categories(user_id, id, kind)
    on delete cascade,
  constraint assistant_memories_account_fkey
    foreign key (user_id, account_id, currency_code)
    references public.accounts(user_id, id, currency_code)
    on delete cascade,
  constraint assistant_memories_shape_check check (
    (
      memory_type = 'category_rule'
      and merchant_key is not null
      and length(merchant_key) between 2 and 80
      and merchant_key = btrim(merchant_key)
      and merchant_label is not null
      and length(btrim(merchant_label)) between 2 and 80
      and kind is not null
      and category_id is not null
      and account_id is null
      and currency_code is null
      and concept_key is null
      and concept_label is null
      and transaction_id is null
      and included is null
    )
    or (
      memory_type = 'default_account'
      and account_id is not null
      and currency_code is not null
      and merchant_key is null
      and merchant_label is null
      and kind is null
      and category_id is null
      and concept_key is null
      and concept_label is null
      and transaction_id is null
      and included is null
    )
    or (
      memory_type = 'concept_choice'
      and concept_key is not null
      and length(concept_key) between 2 and 80
      and concept_key = btrim(concept_key)
      and concept_label is not null
      and length(btrim(concept_label)) between 2 and 80
      and transaction_id is not null
      and included is not null
      and merchant_key is null
      and merchant_label is null
      and kind is null
      and category_id is null
      and account_id is null
      and currency_code is null
    )
  )
);

create unique index assistant_memories_category_rule_uidx
  on public.assistant_memories (user_id, merchant_key, kind)
  where memory_type = 'category_rule';

create unique index assistant_memories_default_account_uidx
  on public.assistant_memories (user_id, currency_code)
  where memory_type = 'default_account';

create unique index assistant_memories_concept_choice_uidx
  on public.assistant_memories (user_id, concept_key, transaction_id)
  where memory_type = 'concept_choice';

create index assistant_memories_user_type_idx
  on public.assistant_memories (user_id, memory_type, updated_at desc);

create index assistant_memories_category_idx
  on public.assistant_memories (user_id, category_id)
  where category_id is not null;

create index assistant_memories_account_idx
  on public.assistant_memories (user_id, account_id)
  where account_id is not null;

create index assistant_memories_tx_idx
  on public.assistant_memories (transaction_id)
  where transaction_id is not null;

alter table public.assistant_memories enable row level security;

revoke all on table public.assistant_memories from public, anon, authenticated;
grant select, insert, update, delete on table public.assistant_memories to authenticated;
grant select, insert, update, delete on table public.assistant_memories to service_role;

create policy assistant_memories_select on public.assistant_memories
  for select to authenticated
  using (user_id = (select auth.jwt()->>'sub'));

create policy assistant_memories_insert on public.assistant_memories
  for insert to authenticated
  with check (
    user_id = (select auth.jwt()->>'sub')
    and (
      transaction_id is null
      or exists (
        select 1
        from public.transactions t
        where t.id = transaction_id
          and t.user_id = (select auth.jwt()->>'sub')
      )
    )
  );

create policy assistant_memories_update on public.assistant_memories
  for update to authenticated
  using (user_id = (select auth.jwt()->>'sub'))
  with check (
    user_id = (select auth.jwt()->>'sub')
    and (
      transaction_id is null
      or exists (
        select 1
        from public.transactions t
        where t.id = transaction_id
          and t.user_id = (select auth.jwt()->>'sub')
      )
    )
  );

create policy assistant_memories_delete on public.assistant_memories
  for delete to authenticated
  using (user_id = (select auth.jwt()->>'sub'));
