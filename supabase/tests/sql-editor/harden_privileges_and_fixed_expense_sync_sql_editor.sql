-- Solo en el SQL Editor del proyecto ref noajgkogaqoxzrnegxkl, rama main (verificar antes de ejecutar).
-- Ejecutar el archivo completo en una sola consulta. IDs y montos sintéticos.
-- Ante cualquier error no capturado, detenerse; no interpretar un resultado parcial.
-- PASS solo es válido si aparece antes de ROLLBACK y no hubo errores.
begin;

-- 1. Verificar privilegios efectivos de PUBLIC, anon y authenticated en todas las tablas de public.
do $$
declare
  v_bad text;
begin
  -- Ninguna tabla de public debe otorgar privilegios a PUBLIC o anon.
  select string_agg(table_name || ':' || grantee || ':' || privilege_type, ', ')
    into v_bad
    from information_schema.table_privileges
   where table_schema = 'public'
     and grantee in ('PUBLIC', 'anon');
  if v_bad is not null then
    raise exception 'Privilegios inesperados para PUBLIC/anon: %', v_bad;
  end if;

  -- authenticated nunca debe tener TRUNCATE, TRIGGER ni REFERENCES en ninguna tabla de public.
  select string_agg(table_name || ':' || privilege_type, ', ')
    into v_bad
    from information_schema.table_privileges
   where table_schema = 'public'
     and grantee = 'authenticated'
     and privilege_type in ('TRUNCATE', 'TRIGGER', 'REFERENCES');
  if v_bad is not null then
    raise exception 'authenticated conserva privilegios peligrosos: %', v_bad;
  end if;

  -- p_activo no debe exponer ningún privilegio a authenticated.
  if exists (
    select 1 from information_schema.table_privileges
     where table_schema = 'public'
       and table_name = 'p_activo'
       and grantee in ('PUBLIC', 'anon', 'authenticated')
  ) then
    raise exception 'p_activo sigue otorgando privilegios a PUBLIC/anon/authenticated';
  end if;

  -- Tablas sin DELETE directo para authenticated.
  select string_agg(table_name || ':' || privilege_type, ', ')
    into v_bad
    from information_schema.table_privileges
   where table_schema = 'public'
     and grantee = 'authenticated'
     and table_name in (
       'account_template_preferences',
       'user_preferences',
       'category_default_seeds',
       'finance_import_batches',
       'finance_bundle_batches',
       'fixed_expense_periods'
     )
     and privilege_type = 'DELETE';
  if v_bad is not null then
    raise exception 'authenticated conserva DELETE indebido: %', v_bad;
  end if;

  -- Tablas solo INSERT/SELECT para authenticated (sin UPDATE).
  select string_agg(table_name || ':' || privilege_type, ', ')
    into v_bad
    from information_schema.table_privileges
   where table_schema = 'public'
     and grantee = 'authenticated'
     and table_name in (
       'category_default_seeds',
       'finance_import_batches',
       'finance_bundle_batches',
       'fixed_expense_periods'
     )
     and privilege_type = 'UPDATE';
  if v_bad is not null then
    raise exception 'authenticated conserva UPDATE indebido: %', v_bad;
  end if;
end $$;

-- 2. Probar bajo el rol authenticated real (sin BYPASSRLS) que TRUNCATE, rango inválido y tope de sync funcionan.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"user_hardening_test","role":"authenticated"}', true);

do $$
begin
  -- TRUNCATE debe fallar por falta de permisos (42501).
  begin
    execute 'truncate table public.accounts';
    raise exception 'TRUNCATE en accounts debió ser rechazado';
  exception when insufficient_privilege then
    null;
  end;

  -- Acceso a p_activo debe fallar por falta de permisos (42501).
  begin
    perform 1 from public.p_activo limit 1;
    raise exception 'SELECT en p_activo debió ser rechazado';
  exception when insufficient_privilege then
    null;
  end;

  -- start_month anterior a 2000-01-01 debe fallar por CHECK (23514).
  begin
    insert into public.fixed_expenses(name, amount, currency_code, due_day, start_month)
    values ('Antiguo', 100, 'ARS', 1, date '1999-12-01');
    raise exception 'start_month 1999-12-01 debió ser rechazado';
  exception when check_violation then
    null;
  end;

  -- start_month posterior a 2099-12-01 debe fallar por CHECK (23514).
  begin
    insert into public.fixed_expenses(name, amount, currency_code, due_day, start_month)
    values ('Futuro', 100, 'ARS', 1, date '2100-01-01');
    raise exception 'start_month 2100-01-01 debió ser rechazado';
  exception when check_violation then
    null;
  end;
end $$;

-- 3. Probar el tope por llamada (400 períodos por plan) y el avance incremental sin duplicados.
do $$
declare
  v_plan_id uuid;
  v_count_1 integer;
  v_count_2 integer;
begin
  insert into public.fixed_expenses(name, amount, currency_code, due_day, start_month, frequency, due_weekday)
  values ('Semanal histórico', 100, 'ARS', 1, date '2000-01-01', 'weekly', 1)
  returning id into v_plan_id;

  perform public.sync_fixed_expense_periods(v_plan_id);
  select count(*) into v_count_1
    from public.fixed_expense_periods
   where user_id = 'user_hardening_test' and expense_id = v_plan_id;

  if v_count_1 <> 400 then
    raise exception 'Se esperaban exactamente 400 períodos en la primera llamada, se generaron %', v_count_1;
  end if;

  perform public.sync_fixed_expense_periods(v_plan_id);
  select count(*) into v_count_2
    from public.fixed_expense_periods
   where user_id = 'user_hardening_test' and expense_id = v_plan_id;

  if v_count_2 <> 800 then
    raise exception 'Se esperaban 800 períodos tras la segunda llamada incremental, hay %', v_count_2;
  end if;
end $$;

select 'PASS: permisos endurecidos, p_activo aislada, rango 2000-2099 y sync acotado verificados' as resultado;
rollback;
