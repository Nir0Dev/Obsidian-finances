-- Explicit destructive RPC. Ownership comes only from the verified session.
-- SECURITY DEFINER permits deletion of internal receipts without granting table DELETE to clients.
create function public.reset_own_finance_data(p_mode text, p_confirmation text)
returns void language plpgsql security definer set search_path='' as $$
declare u text := auth.jwt()->>'sub';
begin
 if u is null or u='' then raise insufficient_privilege; end if;
 if p_mode is null or p_mode not in ('movements','reset','delete_account') then raise check_violation; end if;
 if p_confirmation is distinct from (case p_mode when 'movements' then 'BORRAR MOVIMIENTOS'
 when 'reset' then 'EMPEZAR DE CERO' else 'ELIMINAR MI CUENTA' end) then raise check_violation; end if;
 perform pg_advisory_xact_lock(hashtextextended(u,0));
 delete from public.transactions where user_id=u;
 delete from public.finance_bundle_batches where user_id=u;
 delete from public.finance_import_batches where user_id=u;
 if p_mode <> 'movements' then
   delete from public.accounts where user_id=u;
   delete from public.categories where user_id=u;
   delete from public.account_template_preferences where user_id=u;
   delete from public.category_default_seeds where user_id=u;
 end if;
end;
$$;
revoke all on function public.reset_own_finance_data(text,text) from public,anon;
grant execute on function public.reset_own_finance_data(text,text) to authenticated;
