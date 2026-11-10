-- Fase 3A: esquema nuevo. Revisar destino y políticas antes de aplicarlo.
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id text not null default (auth.jwt()->>'sub'),
  name text not null check (length(btrim(name)) > 0),
  kind text not null check (kind in ('cash', 'bank', 'credit', 'investment')),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  opening_balance numeric(20, 2) not null default 0
    check (opening_balance > -1000000000000000000 and opening_balance < 1000000000000000000),
  created_at timestamptz not null default now(),
  unique (user_id, id, currency_code)
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id text not null default (auth.jwt()->>'sub'),
  name text not null check (length(btrim(name)) > 0),
  kind text not null check (kind in ('income', 'expense')),
  created_at timestamptz not null default now(),
  unique (user_id, id, kind),
  unique (user_id, kind, name)
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id text not null default (auth.jwt()->>'sub'),
  kind text not null check (kind in ('income', 'expense', 'transfer')),
  amount numeric(20, 2) not null check (amount > 0 and amount < 1000000000000000000),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  account_id uuid not null,
  transfer_account_id uuid,
  category_id uuid,
  note text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint transactions_shape check (
    (kind = 'transfer' and category_id is null and transfer_account_id is not null and transfer_account_id <> account_id)
    or (kind in ('income', 'expense') and category_id is not null and transfer_account_id is null)
  ),
  constraint transactions_source_account_fkey foreign key (user_id, account_id, currency_code)
    references public.accounts (user_id, id, currency_code) on delete restrict,
  constraint transactions_target_account_fkey foreign key (user_id, transfer_account_id, currency_code)
    references public.accounts (user_id, id, currency_code) on delete restrict,
  constraint transactions_category_fkey foreign key (user_id, category_id, kind)
    references public.categories (user_id, id, kind) on delete restrict
);

create index accounts_user_id_idx on public.accounts (user_id);
create index categories_user_id_idx on public.categories (user_id);
create index transactions_user_occurred_idx on public.transactions (user_id, occurred_at desc);
create index transactions_source_account_idx on public.transactions (user_id, account_id);
create index transactions_target_account_idx on public.transactions (user_id, transfer_account_id)
  where transfer_account_id is not null;
create index transactions_category_idx on public.transactions (user_id, category_id)
  where category_id is not null;

alter table public.accounts enable row level security;
alter table public.categories enable row level security;
alter table public.transactions enable row level security;

revoke all on public.accounts, public.categories, public.transactions from public, anon;
grant select, insert, update, delete on public.accounts, public.categories, public.transactions to authenticated;

create policy accounts_select on public.accounts for select to authenticated
  using (user_id = (select auth.jwt()->>'sub'));
create policy accounts_insert on public.accounts for insert to authenticated
  with check (user_id = (select auth.jwt()->>'sub'));
create policy accounts_update on public.accounts for update to authenticated
  using (user_id = (select auth.jwt()->>'sub'))
  with check (user_id = (select auth.jwt()->>'sub'));
create policy accounts_delete on public.accounts for delete to authenticated
  using (user_id = (select auth.jwt()->>'sub'));

create policy categories_select on public.categories for select to authenticated
  using (user_id = (select auth.jwt()->>'sub'));
create policy categories_insert on public.categories for insert to authenticated
  with check (user_id = (select auth.jwt()->>'sub'));
create policy categories_update on public.categories for update to authenticated
  using (user_id = (select auth.jwt()->>'sub'))
  with check (user_id = (select auth.jwt()->>'sub'));
create policy categories_delete on public.categories for delete to authenticated
  using (user_id = (select auth.jwt()->>'sub'));

create policy transactions_select on public.transactions for select to authenticated
  using (user_id = (select auth.jwt()->>'sub'));
create policy transactions_insert on public.transactions for insert to authenticated
  with check (user_id = (select auth.jwt()->>'sub'));
create policy transactions_update on public.transactions for update to authenticated
  using (user_id = (select auth.jwt()->>'sub'))
  with check (user_id = (select auth.jwt()->>'sub'));
create policy transactions_delete on public.transactions for delete to authenticated
  using (user_id = (select auth.jwt()->>'sub'));
