-- Ejecutar solo en un proyecto autorizado tras 20261125130000_settings_appearance.sql.
-- Consulta única; identidades sintéticas; no deja datos por ROLLBACK.
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"user_appearance_a_20261125","role":"authenticated"}', true);

do $$ begin
  if current_user <> 'authenticated' or
     (select rolbypassrls from pg_roles where rolname = current_user) then
    raise exception 'La prueba requiere authenticated sin BYPASSRLS';
  end if;
  if has_table_privilege('anon', 'public.account_template_preferences', 'select') then
    raise exception 'anon puede consultar preferencias';
  end if;
end $$;

insert into public.accounts (id, name, kind, currency_code, opening_balance)
values ('00000000-0000-4000-8000-0000000000b1', 'Cuenta sintética', 'cash', 'ARS', 0);
insert into public.categories (id, name, kind, icon, icon_color)
values ('00000000-0000-4000-8000-0000000000b2', 'Categoría sintética', 'expense', 'food', '#1baf7a');
insert into public.transactions (id, kind, amount, currency_code, account_id, category_id)
values ('00000000-0000-4000-8000-0000000000b3', 'expense', 10, 'ARS',
  '00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000b2');

do $$ declare rejected boolean := false; begin
  begin
    perform public.update_category_with_movements(
      '00000000-0000-4000-8000-0000000000b2', 'Nuevo nombre', 'income', 'salary', '#3987e5', false);
  exception when sqlstate 'P0001' then rejected := true;
  end;
  if not rejected then raise exception 'Cambió el tipo sin confirmación'; end if;
  if (select kind from public.transactions where id = '00000000-0000-4000-8000-0000000000b3') <> 'expense' then
    raise exception 'La operación rechazada alteró movimientos';
  end if;
end $$;

do $$ declare changed integer; begin
  changed := public.update_category_with_movements(
    '00000000-0000-4000-8000-0000000000b2', 'Nuevo nombre', 'income', 'salary', '#3987e5', true);
  if changed <> 1 or
     (select kind from public.transactions where id = '00000000-0000-4000-8000-0000000000b3') <> 'income' or
     (select kind from public.categories where id = '00000000-0000-4000-8000-0000000000b2') <> 'income' then
    raise exception 'La categoría y su movimiento no cambiaron juntos';
  end if;
end $$;

insert into public.account_template_preferences (kind, name, icon, icon_color)
values ('wallet', 'Mi billetera', 'wallet', '#9085e9');
select set_config('request.jwt.claims', '{"sub":"user_appearance_b_20261125","role":"authenticated"}', true);
do $$ declare rejected boolean := false; begin
  begin
    insert into public.account_template_preferences (user_id, kind, name, icon, icon_color)
    values ('user_appearance_a_20261125', 'bank', 'Ajeno', 'bank', '#3987e5');
  exception when insufficient_privilege then rejected := true;
  end;
  if not rejected then raise exception 'B pudo crear preferencias para A'; end if;
end $$;
do $$ begin
  if exists (select 1 from public.categories where id = '00000000-0000-4000-8000-0000000000b2')
     or exists (select 1 from public.transactions where id = '00000000-0000-4000-8000-0000000000b3')
     or exists (select 1 from public.account_template_preferences where kind = 'wallet') then
    raise exception 'B pudo leer datos de A';
  end if;
end $$;

do $$ declare rejected boolean := false; begin
  begin
    perform public.update_category_with_movements(
      '00000000-0000-4000-8000-0000000000b2', 'Ajena', 'expense', 'food', '#1baf7a', true);
  exception when sqlstate 'P0002' then rejected := true;
  end;
  if not rejected then raise exception 'B pudo editar la categoría de A'; end if;
end $$;

select 'PASS: apariencia privada, confirmación y cambio atómico de tipo' as resultado;
rollback;
