-- Fase 3B: ampliar los tipos de cuenta sin modificar filas existentes.
alter table public.accounts
  drop constraint accounts_kind_check,
  add constraint accounts_kind_check
    check (kind in ('cash', 'bank', 'credit', 'investment', 'wallet'));
