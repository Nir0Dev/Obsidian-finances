-- Solo después de aplicar 20261125120000_accounts_other.sql al proyecto autorizado.
-- Una sola consulta: datos sintéticos, sin persistencia por ROLLBACK.
begin;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"user_other_test_a_20261125","role":"authenticated"}', true);

do $$
begin
  if current_user <> 'authenticated'
     or (select rolbypassrls from pg_roles where rolname = current_user) then
    raise exception 'La prueba requiere authenticated sin BYPASSRLS';
  end if;
end $$;

insert into public.accounts (id, name, kind, currency_code, opening_balance)
values ('00000000-0000-4000-8000-0000000000a4', 'Otra de prueba', 'other', 'ARS', 0);

do $$
begin
  if (select count(*) from public.accounts
      where id = '00000000-0000-4000-8000-0000000000a4'
        and kind = 'other' and opening_balance = 0) <> 1 then
    raise exception 'El tipo Otra no se guardó como cuenta propia con saldo cero';
  end if;
end $$;

select set_config('request.jwt.claims',
  '{"sub":"user_other_test_b_20261125","role":"authenticated"}', true);
do $$
begin
  if exists (select 1 from public.accounts
             where id = '00000000-0000-4000-8000-0000000000a4') then
    raise exception 'B pudo leer la cuenta de A';
  end if;
end $$;

select 'PASS: tipo Otra y aislamiento RLS' as resultado;
rollback;
