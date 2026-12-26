import type { NextRequest } from "next/server";
import { verifyWebhook } from "@clerk/nextjs/webhooks";
import { pushDatabase } from "@/features/push/server";

export async function POST(request: NextRequest) {
  if (!process.env.CLERK_WEBHOOK_SIGNING_SECRET || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return Response.json({ ok: false }, { status: 503 });
  }
  const event = await verifyWebhook(request).catch(() => null);
  if (!event) return Response.json({ ok: false }, { status: 400 });
  if (event.type === "user.created") {
    const { error } = await pushDatabase().rpc("seed_categories_for", { clerk_user_id: event.data.id });
    if (error) return Response.json({ ok: false }, { status: 503 });
  }
  if (event.type === "user.deleted") {
    const deletedUserId = event.data.id;
    if (!deletedUserId) return Response.json({ ok: false }, { status: 400 });
    const { error } = await pushDatabase().rpc("delete_user_data_for", { p_user_id: deletedUserId });
    if (error) return Response.json({ ok: false }, { status: 503 });
  }
  return Response.json({ ok: true });
}
