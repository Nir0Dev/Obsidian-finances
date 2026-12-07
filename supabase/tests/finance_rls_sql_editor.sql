-- Solo en el SQL Editor del proyecto ref noajgkogaqoxzrnegxkl, rama main (verificar antes de ejecutar).
-- Ejecutar el archivo completo en una sola consulta. IDs y montos sintéticos.
-- Ante cualquier error no capturado, detenerse; no interpretar un resultado parcial.
-- PASS solo es válido si aparece antes de ROLLBACK y no hubo errores.
begin;
set local role authenticated;
do $$
begin
  if current_user <> 'authenticated'
     or (select rolbypassrls from pg_roles where rolname = current_user) then
    raise exception 'La prueba debe correr como authenticated sin BYPASSRLS';
  end if;
end $$;
select set_config('request.jwt.claims', '{"sub":"user_test_a","role":"authenticated"}', true);

insert into public.accounts (id, name, kind, currency_code)
values ('00000000-0000-4000-8000-000000000001', 'Cuenta A', 'bank', 'ARS');
insert into public.categories (id, name, kind)
values ('00000000-0000-4000-8000-000000000011', 'Comida A', 'expense');
insert into public.transactions (id, kind, amount, currency_code, account_id, category_id)
values ('00000000-0000-4000-8000-000000000021', 'expense', 25.50, 'ARS',
        '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000011');

select set_config('request.jwt.claims', '{"sub":"user_test_b","role":"authenticated"}', true);
insert into public.accounts (id, name, kind, currency_code)
values ('00000000-0000-4000-8000-000000000002', 'Cuenta B', 'bank', 'ARS'),
       ('00000000-0000-4000-8000-000000000003', 'Ahorro B', 'cash', 'ARS');
insert into public.categories (id, name, kind)
values ('00000000-0000-4000-8000-000000000012', 'Comida B', 'expense');
insert into public.transactions (id, kind, amount, currency_code, account_id, category_id)
values ('00000000-0000-4000-8000-000000000022', 'expense', 12.75, 'ARS',
        '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000012');

-- Comprobar el aislamiento en ambos sentidos antes de modificar filas.
select set_config('request.jwt.claims', '{"sub":"user_test_a","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.accounts where id in ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003')) <> 1
     or (select count(*) from public.categories where id in ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000012')) <> 1
     or (select count(*) from public.transactions where id in ('00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000022')) <> 1
     or exists (select 1 from public.accounts where id in ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003') and user_id <> 'user_test_a')
     or exists (select 1 from public.categories where id in ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000012') and user_id <> 'user_test_a')
     or exists (select 1 from public.transactions where id in ('00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000022') and user_id <> 'user_test_a') then
    raise exception 'A puede ver filas de B o no ve sus propias filas';
  end if;
end $$;
select set_config('request.jwt.claims', '{"sub":"user_test_b","role":"authenticated"}', true);
do $$
declare affected integer;
begin
  if (select count(*) from public.accounts where id in ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003')) <> 2
     or (select count(*) from public.categories where id in ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000012')) <> 1
     or (select count(*) from public.transactions where id in ('00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000022')) <> 1
     or exists (select 1 from public.accounts where id in ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003') and user_id <> 'user_test_b')
     or exists (select 1 from public.categories where id in ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000012') and user_id <> 'user_test_b')
     or exists (select 1 from public.transactions where id in ('00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000022') and user_id <> 'user_test_b') then
    raise exception 'B puede ver filas de A o no ve sus propias filas';
  end if;

  update public.accounts set name = 'Intrusión' where id = '00000000-0000-4000-8000-000000000001';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'B pudo modificar la cuenta de A'; end if;
  update public.categories set name = 'Intrusión' where id = '00000000-0000-4000-8000-000000000011';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'B pudo modificar la categoría de A'; end if;
  update public.transactions set note = 'Intrusión' where id = '00000000-0000-4000-8000-000000000021';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'B pudo modificar el movimiento de A'; end if;
  delete from public.accounts where id = '00000000-0000-4000-8000-000000000001';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'B pudo borrar la cuenta de A'; end if;
  delete from public.categories where id = '00000000-0000-4000-8000-000000000011';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'B pudo borrar la categoría de A'; end if;
  delete from public.transactions where id = '00000000-0000-4000-8000-000000000021';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'B pudo borrar el movimiento de A'; end if;

  begin
    insert into public.accounts (user_id, name, kind, currency_code)
    values ('user_test_a', 'Suplantación', 'cash', 'ARS');
    raise exception 'B pudo insertar una cuenta con dueño A';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.accounts set user_id = 'user_test_a'
    where id = '00000000-0000-4000-8000-000000000003';
    raise exception 'B pudo cambiar el dueño de su cuenta';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.categories (user_id, name, kind)
    values ('user_test_a', 'Suplantación', 'expense');
    raise exception 'B pudo insertar una categoría con dueño A';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.transactions (user_id, kind, amount, currency_code, account_id, category_id)
    values ('user_test_a', 'expense', 1, 'ARS', '00000000-0000-4000-8000-000000000001',
            '00000000-0000-4000-8000-000000000011');
    raise exception 'B pudo insertar un movimiento con dueño A';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.transactions (kind, amount, currency_code, account_id, category_id)
    values ('expense', 1, 'ARS', '00000000-0000-4000-8000-000000000001',
            '00000000-0000-4000-8000-000000000012');
    raise exception 'B pudo referenciar una cuenta de A';
  exception when foreign_key_violation then null;
  end;

  begin
    insert into public.transactions (kind, amount, currency_code, account_id, category_id)
    values ('expense', 0, 'ARS', '00000000-0000-4000-8000-000000000002',
            '00000000-0000-4000-8000-000000000012');
    raise exception 'Se aceptó un movimiento de importe cero';
  exception when check_violation then null;
  end;

  begin
    insert into public.transactions (kind, amount, currency_code, account_id, category_id)
    values ('expense', 1, 'ARS', '00000000-0000-4000-8000-000000000002',
            '00000000-0000-4000-8000-000000000011');
    raise exception 'B pudo referenciar una categoría de A';
  exception when foreign_key_violation then null;
  end;

  begin
    insert into public.transactions (kind, amount, currency_code, account_id, transfer_account_id)
    values ('transfer', 1, 'ARS', '00000000-0000-4000-8000-000000000002',
            '00000000-0000-4000-8000-000000000001');
    raise exception 'B pudo transferir a una cuenta de A';
  exception when foreign_key_violation then null;
  end;

  update public.transactions set note = 'Propio' where id = '00000000-0000-4000-8000-000000000022';
  get diagnostics affected = row_count;
  if affected <> 1 then raise exception 'B no pudo modificar su movimiento'; end if;
  update public.categories set name = 'Comida propia' where id = '00000000-0000-4000-8000-000000000012';
  get diagnostics affected = row_count;
  if affected <> 1 then raise exception 'B no pudo modificar su categoría'; end if;
  update public.accounts set name = 'Cuenta propia' where id = '00000000-0000-4000-8000-000000000002';
  get diagnostics affected = row_count;
  if affected <> 1 then raise exception 'B no pudo modificar su cuenta'; end if;
  delete from public.transactions where id = '00000000-0000-4000-8000-000000000022';
  get diagnostics affected = row_count;
  if affected <> 1 then raise exception 'B no pudo borrar su movimiento'; end if;
  delete from public.categories where id = '00000000-0000-4000-8000-000000000012';
  get diagnostics affected = row_count;
  if affected <> 1 then raise exception 'B no pudo borrar su categoría'; end if;
  delete from public.accounts where id = '00000000-0000-4000-8000-000000000003';
  get diagnostics affected = row_count;
  if affected <> 1 then raise exception 'B no pudo borrar su cuenta sin movimientos'; end if;
end $$;

select set_config('request.jwt.claims', '{}', true);
do $$
begin
  if (select count(*) from public.accounts) <> 0
     or (select count(*) from public.categories) <> 0
     or (select count(*) from public.transactions) <> 0 then
    raise exception 'Una solicitud sin identidad ve datos';
  end if;
end $$;
set local role anon;
do $$
declare table_name text;
visible_rows integer;
begin
  if current_user <> 'anon'
     or (select rolbypassrls from pg_roles where rolname = current_user) then
    raise exception 'La prueba debe correr como anon sin BYPASSRLS';
  end if;
  foreach table_name in array array['accounts', 'categories', 'transactions'] loop
    if has_table_privilege(current_user, format('public.%I', table_name), 'SELECT')
       or has_table_privilege(current_user, format('public.%I', table_name), 'INSERT')
       or has_table_privilege(current_user, format('public.%I', table_name), 'UPDATE')
       or has_table_privilege(current_user, format('public.%I', table_name), 'DELETE') then
      raise exception 'anon tiene privilegios CRUD sobre %', table_name;
    end if;
    begin
      execute format('select count(*) from public.%I', table_name) into visible_rows;
      raise exception 'anon pudo leer %', table_name;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
select 'PASS: aislamiento sintético y permisos anon verificados; comprobar ROLLBACK' as resultado;
rollback;
