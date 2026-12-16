-- Ejecutar solo tras aplicar la migración en el proyecto Supabase autorizado.
-- Identidades sintéticas. El archivo completo debe ejecutarse como una sola consulta.
-- PASS solo cuenta si aparece antes de ROLLBACK y no hubo errores.
begin;
set local role authenticated;

do $$
begin
  if current_user <> 'authenticated'
     or (select rolbypassrls from pg_roles where rolname = current_user) then
    raise exception 'La prueba requiere authenticated sin BYPASSRLS';
  end if;
  if has_function_privilege('anon', 'public.ensure_default_categories()', 'execute')
     or has_table_privilege('anon', 'public.category_default_seeds', 'select') then
    raise exception 'Anon tiene acceso indebido a las categorías predeterminadas';
  end if;
end $$;

select set_config('request.jwt.claims',
  '{"sub":"user_default_test_a_20261124","role":"authenticated"}', true);
select public.ensure_default_categories();

do $$
begin
  if (select count(*) from public.categories) <> 18
     or (select count(*) from public.category_default_seeds) <> 1 then
    raise exception 'A no recibió sus 18 categorías iniciales';
  end if;
end $$;

update public.categories set name = 'Gastos varios'
where kind = 'expense' and name = 'Otros gastos';
delete from public.categories
where kind = 'income' and name = 'Sueldo';
select public.ensure_default_categories();

do $$
begin
  if (select count(*) from public.categories) <> 17
     or exists (select 1 from public.categories where name in ('Otros gastos', 'Sueldo'))
     or not exists (select 1 from public.categories where name = 'Gastos varios') then
    raise exception 'Las categorías editadas o borradas se regeneraron';
  end if;
end $$;

select set_config('request.jwt.claims',
  '{"sub":"user_default_test_b_20261124","role":"authenticated"}', true);
select public.ensure_default_categories();

do $$
begin
  if (select count(*) from public.categories) <> 18
     or (select count(*) from public.category_default_seeds) <> 1
     or exists (select 1 from public.categories where name = 'Gastos varios')
     or exists (select 1 from public.category_default_seeds
                where user_id = 'user_default_test_a_20261124') then
    raise exception 'B no recibió sus categorías o puede ver filas de A';
  end if;

  begin
    insert into public.category_default_seeds (user_id)
    values ('user_default_test_c_20261124');
    raise exception 'B pudo crear estado para otro usuario';
  exception when insufficient_privilege then null;
  end;
end $$;

select 'PASS: categorías únicas por usuario, personalización y aislamiento RLS' as resultado;
rollback;
