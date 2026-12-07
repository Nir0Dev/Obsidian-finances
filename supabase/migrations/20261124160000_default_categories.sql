-- Inicialización única por usuario. No cambia categorías ni cuentas existentes.
create table public.category_default_seeds (
  user_id text primary key default (auth.jwt()->>'sub'),
  seeded_at timestamptz not null default now()
);

alter table public.category_default_seeds enable row level security;
revoke all on public.category_default_seeds from public, anon;
grant select, insert on public.category_default_seeds to authenticated;

create policy category_default_seeds_select on public.category_default_seeds
  for select to authenticated
  using (user_id = (select auth.jwt()->>'sub'));
create policy category_default_seeds_insert on public.category_default_seeds
  for insert to authenticated
  with check (user_id = (select auth.jwt()->>'sub'));

create function public.ensure_default_categories()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  clerk_user_id text := auth.jwt()->>'sub';
  inserted_count integer;
begin
  if clerk_user_id is null or clerk_user_id = '' then
    raise exception 'Authenticated Clerk identity required' using errcode = '42501';
  end if;

  insert into public.category_default_seeds (user_id)
  values (clerk_user_id)
  on conflict do nothing;
  if not found then return 0; end if;

  insert into public.categories (user_id, kind, name)
  select clerk_user_id, preset.kind, preset.name
  from (values
    ('expense', 'Comida y bebida'),
    ('expense', 'Deudas'),
    ('expense', 'Educación'),
    ('expense', 'Entretenimiento'),
    ('expense', 'Impuestos'),
    ('expense', 'Otros gastos'),
    ('expense', 'Ropa'),
    ('expense', 'Salud'),
    ('expense', 'Servicios'),
    ('expense', 'Supermercado'),
    ('expense', 'Suscripciones'),
    ('expense', 'Transporte'),
    ('expense', 'Viajes'),
    ('expense', 'Vivienda'),
    ('income', 'Inversiones'),
    ('income', 'Negocios'),
    ('income', 'Otros ingresos'),
    ('income', 'Sueldo')
  ) as preset(kind, name)
  where not exists (
    select 1 from public.categories as existing
    where existing.user_id = clerk_user_id
      and existing.kind = preset.kind
      and lower(btrim(existing.name)) = lower(preset.name)
  )
  on conflict (user_id, kind, name) do nothing;

  get diagnostics inserted_count = row_count;
  return inserted_count;
end;
$$;

revoke all on function public.ensure_default_categories() from public, anon;
grant execute on function public.ensure_default_categories() to authenticated;
notify pgrst, 'reload schema';
