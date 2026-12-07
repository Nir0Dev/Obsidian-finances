-- Solo lectura. Comprobar primero proyecto Obsidian-finances / noajgkogaqoxzrnegxkl.
-- No demuestra aislamiento con Clerk ni autoriza aplicar migraciones.
begin read only;
select current_database() as database_name, current_user as effective_role,
  version() as postgres_version,
  to_regclass('supabase_migrations.schema_migrations') as migration_history_table;

select n.nspname as schema_name, c.relname as table_name, c.relrowsecurity as rls_enabled
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname in
  ('accounts','categories','transactions','category_default_seeds','account_template_preferences','finance_import_batches')
order by c.relname;

select table_name, column_name, data_type, is_nullable, column_default
from information_schema.columns where table_schema = 'public'
and table_name in ('accounts','categories','transactions','category_default_seeds','account_template_preferences','finance_import_batches')
order by table_name, ordinal_position;

select conrelid::regclass as table_name, conname, pg_get_constraintdef(oid) as definition
from pg_constraint where conrelid in (select c.oid from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in ('accounts','categories','transactions','finance_import_batches'))
order by table_name, conname;

select p.proname, pg_get_function_identity_arguments(p.oid) as arguments,
  p.prosecdef as security_definer, p.proconfig as settings, pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in ('clear_account_movements','ensure_default_categories','valid_finance_icon','valid_finance_icon_color','update_category_with_movements','import_finance_movements')
order by p.proname;

select schemaname, tablename, policyname, roles, cmd, qual, with_check from pg_policies
where schemaname='public' and tablename in ('accounts','categories','transactions','category_default_seeds','account_template_preferences','finance_import_batches')
order by tablename, policyname;

select table_name, grantee, privilege_type from information_schema.table_privileges
where table_schema='public' and grantee in ('anon','authenticated','PUBLIC')
and table_name in ('accounts','categories','transactions','category_default_seeds','account_template_preferences','finance_import_batches')
order by table_name, grantee, privilege_type;

-- Si migration_history_table no es NULL, consultar aparte:
-- select version, name from supabase_migrations.schema_migrations order by version;
rollback;
