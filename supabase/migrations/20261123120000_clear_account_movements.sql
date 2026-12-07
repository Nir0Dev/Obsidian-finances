-- Registra la función de vaciado ya creada en el proyecto remoto mediante SQL Editor.
-- Para instalaciones nuevas, la CLI aplica esta migración normalmente.
create function public.clear_account_movements(
  p_account_id uuid,
  p_confirmation text
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id text := auth.jwt()->>'sub';
  v_deleted integer;
begin
  if v_user_id is null then
    raise exception 'Sesión no válida' using errcode = '42501';
  end if;

  if p_confirmation is distinct from 'VACIAR' then
    raise exception 'Confirmación incorrecta' using errcode = 'P0001';
  end if;

  perform 1
    from public.accounts
   where id = p_account_id
     and user_id = v_user_id
   for update;

  if not found then
    raise exception 'Cuenta no encontrada' using errcode = 'P0002';
  end if;

  delete from public.transactions
   where user_id = v_user_id
     and (
       account_id = p_account_id
       or transfer_account_id = p_account_id
     );

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke execute on function public.clear_account_movements(uuid, text)
  from public, anon;

grant execute on function public.clear_account_movements(uuid, text)
  to authenticated;
