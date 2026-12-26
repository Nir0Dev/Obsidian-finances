-- Obsidian Finances | Server-only writes on assistant_messages
-- Revokes authenticated INSERT/UPDATE/DELETE privileges and drops INSERT/DELETE policies
-- so only the server (service_role) can persist messages and pendingAction metadata.
-- Authenticated users retain SELECT access to their own non-expired messages.

drop policy if exists assistant_messages_insert on public.assistant_messages;
drop policy if exists assistant_messages_delete on public.assistant_messages;

revoke insert, update, delete on table public.assistant_messages from authenticated;
