-- Solo en el SQL Editor del proyecto ref noajgkogaqoxzrnegxkl, rama main (verificar antes de ejecutar).
-- Ejecutar el archivo completo en una sola consulta. IDs y montos sintéticos.
-- Ante cualquier error no capturado, detenerse; no interpretar un resultado parcial.
-- PASS solo es válido si aparece antes de ROLLBACK y no hubo errores.
begin;

-- 1. Verificar privilegios de public.profiles y presencia de las 11 FKs hacia public.profiles.
do $$
declare
  v_fk_count integer;
  v_bad text;
begin
  select string_agg(grantee || ':' || privilege_type, ', ')
    into v_bad
    from information_schema.table_privileges
   where table_schema = 'public'
     and table_name = 'profiles'
     and (
       grantee in ('PUBLIC', 'anon')
       or (grantee = 'authenticated' and privilege_type not in ('SELECT', 'INSERT', 'UPDATE'))
     );
  if v_bad is not null then
    raise exception 'Privilegios inválidos en public.profiles: %', v_bad;
  end if;

  select count(*)
    into v_fk_count
    from pg_constraint
   where contype = 'f'
     and confrelid = 'public.profiles'::regclass;
  if v_fk_count <> 11 then
    raise exception 'Se esperaban 11 FKs hacia public.profiles, se encontraron %', v_fk_count;
  end if;
end $$;

-- 2. Probar bajo rol authenticated (sin BYPASSRLS) independencia de auxiliares, sync, RLS y cascada.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"profile_test_user_a","role":"authenticated"}', true);

do $$
declare
  v_acc uuid;
  v_cat uuid;
  v_prof public.profiles%rowtype;
begin
  -- Escribir primero en una tabla auxiliar auto-crea el perfil centralizado con defaults.
  insert into public.account_template_preferences(kind, name, icon, icon_color)
  values ('wallet', 'Billetera Test', 'wallet', '#2a78d6');

  select * into strict v_prof from public.profiles where user_id = 'profile_test_user_a';
  if v_prof.dollar_type <> 'oficial' or v_prof.default_currency <> 'ARS' then
    raise exception 'Defaults inesperados en perfil auto-creado';
  end if;

  -- Sincronización bidireccional profiles <-> user_preferences.
  update public.profiles set dollar_type = 'bolsa', default_currency = 'USD' where user_id = 'profile_test_user_a';
  if (select dollar_type from public.user_preferences where user_id = 'profile_test_user_a') <> 'bolsa' then
    raise exception 'profiles -> user_preferences no sincronizó';
  end if;

  update public.user_preferences set dollar_type = 'cripto' where user_id = 'profile_test_user_a';
  if (select dollar_type from public.profiles where user_id = 'profile_test_user_a') <> 'cripto' then
    raise exception 'user_preferences -> profiles no sincronizó';
  end if;

  -- Crear cuenta + categoría + movimiento para probar cascada limpia con transactions_category_fkey.
  insert into public.accounts(name, kind, currency_code, opening_balance)
  values ('Banco Test', 'bank', 'ARS', 5000) returning id into v_acc;

  insert into public.categories(name, kind)
  values ('Gasto Test', 'expense') returning id into v_cat;

  insert into public.transactions(kind, amount, currency_code, account_id, category_id)
  values ('expense', 100, 'ARS', v_acc, v_cat);
end $$;

-- Aislamiento frente a un segundo usuario.
select set_config('request.jwt.claims', '{"sub":"profile_test_user_b","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.profiles) <> 0 then
    raise exception 'user_b no debe ver perfiles ajenos';
  end if;

  perform public.ensure_user_profile();
  if (select count(*) from public.profiles) <> 1 then
    raise exception 'ensure_user_profile debe crear únicamente el perfil propio';
  end if;
end $$;

-- Restablecer/eliminar datos financieros de user_a mediante RPC oficial y verificar limpieza sin tocar user_b.
select set_config('request.jwt.claims', '{"sub":"profile_test_user_a","role":"authenticated"}', true);
select public.reset_own_finance_data('reset', 'EMPEZAR DE CERO');

do $$
begin
  if (select count(*) from public.profiles) <> 1
     or (select dollar_type from public.profiles) <> 'oficial'
     or (select default_currency from public.profiles) <> 'ARS'
     or (select count(*) from public.accounts) <> 0
     or (select count(*) from public.categories) <> 0
     or (select count(*) from public.transactions) <> 0
     or (select count(*) from public.account_template_preferences) <> 0 then
    raise exception 'reset no limpió las tablas financieras o no restauró defaults en profiles';
  end if;
end $$;

select set_config('request.jwt.claims', '{"sub":"profile_test_user_b","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.profiles) <> 1 then
    raise exception 'delete_account de user_a afectó a user_b';
  end if;
end $$;

select 'PASS: profiles centralizado, auxiliares independientes, RLS y cascada verificados' as resultado;
rollback;
