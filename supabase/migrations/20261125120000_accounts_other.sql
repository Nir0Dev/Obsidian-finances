-- Permite el tipo de método genérico "Otra" sin cambiar cuentas existentes.
alter table public.accounts
  drop constraint accounts_kind_check,
  add constraint accounts_kind_check
    check (kind in ('cash', 'bank', 'wallet', 'other', 'credit', 'investment'));
