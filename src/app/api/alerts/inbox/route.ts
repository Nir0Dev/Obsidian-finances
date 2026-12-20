import { auth } from "@clerk/nextjs/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const pageSize = 40;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const reply = (body: object, status = 200) => Response.json(body, {
  status, headers: { "Cache-Control": "private, no-store" },
});

export async function GET(request: Request) {
  const { userId } = await auth();
  if (!userId) return reply({ ok: false }, 401);
  const cursor = new URL(request.url).searchParams.get("after");
  if (cursor !== null && !uuid.test(cursor)) return reply({ ok: false }, 400);
  if (process.env.ALERT_INBOX_ENABLED === "0") return reply({ owner: userId, items: [], next: null });
  const db = createServerSupabaseClient();
  if (!cursor) {
    const { error } = await db.rpc("alert_inbox_refresh_own");
    if (error) return reply({ ok: false }, 503);
  }
  let query = db.from("alert_inbox")
    .select("id,occurrence_key,kind,due_date,title,read_at")
    .eq("owner_id", userId).is("resolved_at", null).order("id", { ascending: true }).limit(pageSize + 1);
  if (cursor) query = query.gt("id", cursor);
  const { data, error } = await query;
  if (error) return reply({ ok: false }, 503);
  const items = (data ?? []).slice(0, pageSize);
  return reply({ owner: userId, items, next: data && data.length > pageSize ? items.at(-1)?.id : null });
}

export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) return reply({ ok: false }, 401);
  if (process.env.ALERT_INBOX_ENABLED === "0") return reply({ ok: false }, 404);
  const body = await request.json().catch(() => null);
  if (typeof body?.id !== "string" || !uuid.test(body.id)) return reply({ ok: false }, 400);
  const db = createServerSupabaseClient();
  const { data, error } = await db.rpc("alert_inbox_mark_read", { p_id: body.id });
  if (error) return reply({ ok: false }, 503);
  return data ? reply({ ok: true }) : reply({ ok: false }, 404);
}
