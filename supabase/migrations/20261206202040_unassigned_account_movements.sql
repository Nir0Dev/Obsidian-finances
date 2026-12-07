alter table public.transactions alter column account_id drop not null;
alter table public.transactions drop constraint transactions_source_account_fkey;
alter table public.transactions drop constraint transactions_target_account_fkey;
alter table public.transactions add constraint transactions_source_account_fkey
 foreign key (user_id,account_id,currency_code) references public.accounts(user_id,id,currency_code)
 on delete set null (account_id);
alter table public.transactions add constraint transactions_target_account_fkey
 foreign key (user_id,transfer_account_id,currency_code) references public.accounts(user_id,id,currency_code)
 on delete set null (transfer_account_id);
alter table public.transactions drop constraint transactions_shape;
alter table public.transactions add constraint transactions_shape check (
 (kind='transfer' and category_id is null and (account_id is null or transfer_account_id is null or transfer_account_id<>account_id))
 or (kind in ('income','expense') and category_id is not null and transfer_account_id is null)
);
create index transactions_unassigned_idx on public.transactions(user_id,occurred_at desc)
 where account_id is null or (kind='transfer' and transfer_account_id is null);
