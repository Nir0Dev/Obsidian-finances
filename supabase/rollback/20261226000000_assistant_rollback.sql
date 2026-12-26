-- Rollback script for 20261226000000_assistant.sql
-- Removes ONLY assistant objects and data. NEVER deletes user movements, accounts, categories, goals, or fixed expenses.

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('assistant_cleanup_messages_hourly');
  end if;
exception
  when others then
    null;
end;
$$;

drop function if exists public.assistant_cleanup_user_expired_messages(text);
drop function if exists public.assistant_cleanup_expired_messages();
drop function if exists public.assistant_settle_budget(text, text, numeric, numeric, bigint, bigint, bigint, uuid);
drop function if exists public.assistant_reserve_budget(text, text, numeric, numeric, uuid, integer);
drop function if exists public.assistant_search(text, vector, text, text, timestamptz, timestamptz, uuid, double precision, integer);
drop function if exists public.assistant_aggregate(text, text, timestamptz, timestamptz, uuid[], uuid[], text, text, uuid[], text);
drop function if exists public.assistant_balances();
drop function if exists public.assistant_claim_request(text, uuid, integer);
drop function if exists public.assistant_word_match(text, text);
drop function if exists public.assistant_bigram_similarity(text, text);
drop function if exists public.assistant_fold(text);

drop table if exists public.assistant_embeddings;
drop table if exists public.assistant_budget_reservations;
drop table if exists public.assistant_usage;
drop table if exists public.assistant_operations;
drop table if exists public.assistant_requests;
drop table if exists public.assistant_messages;
drop table if exists public.assistant_participants;
