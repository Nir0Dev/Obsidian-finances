import { auth } from "@clerk/nextjs/server";
import { isPushEnabled } from "@/features/push/config";
import { deliverPush, pushDatabase } from "@/features/push/server";
import { parsePushSubscription } from "@/features/push/subscription";

const reply = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET() {
  const { userId } = await auth();
  if (!userId) return reply({ publicKey: null, enabled: false }, 401);
  const enabled = isPushEnabled();
  return reply({ enabled, publicKey: enabled ? process.env.PUSH_VAPID_PUBLIC_KEY : null });
}

async function smallJson(request: Request) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  let body = "", count = 0;
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return JSON.parse(body + decoder.decode());
      count += value.byteLength;
      if (count > 4096) return null;
      body += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function POST(request: Request) {
  const { userId, sessionId } = await auth();
  if (!userId) return reply({ ok: false }, 401);
  if (request.headers.get("origin") !== new URL(request.url).origin ||
      request.headers.get("sec-fetch-site") === "cross-site" ||
      !/^application\/json(?:;|$)/i.test(request.headers.get("content-type") ?? "")) return reply({ ok: false }, 403);
  if (!isPushEnabled()) return reply({ ok: false }, 503);
  const body = await smallJson(request).catch(() => null);
  const action = body?.action;
  const sub = parsePushSubscription(body?.subscription);
  if (!sub || !["subscribe", "unsubscribe", "test", "status"].includes(action)) return reply({ ok: false }, 400);
  const db = pushDatabase();
  const get = () => db.from("web_push_subscriptions").select("id")
    .eq("owner_id", userId).eq("session_id", sessionId ?? "").eq("endpoint", sub.endpoint).eq("p256dh", sub.p256dh).eq("auth_secret", sub.auth_secret)
    .gt("expires_at", new Date().toISOString()).maybeSingle();
  if (action === "unsubscribe") {
    const { error } = await db.from("web_push_subscriptions").delete()
      .eq("owner_id", userId).eq("endpoint", sub.endpoint).eq("p256dh", sub.p256dh).eq("auth_secret", sub.auth_secret);
    return error ? reply({ ok: false }, 503) : reply({ ok: true, subscribed: false });
  }
  if (action === "subscribe" || action === "test") {
    const { data, error } = await db.rpc("web_push_allow", { p_owner: userId, p_action: action });
    if (error) {
      console.warn("web_push_rate_check_failed", { action, code: error.code });
      return reply({ ok: false }, 503);
    }
    if (!data) return reply({ ok: false }, 429);
  }
  if (action === "subscribe") {
    if (!sessionId) return reply({ ok: false }, 401);
    const { data, error } = await db.rpc("web_push_bind", { p_owner: userId, p_session: sessionId, p_endpoint: sub.endpoint,
      p_p256dh: sub.p256dh, p_auth: sub.auth_secret, p_expire: sub.expires_at });
    if (error) return reply({ ok: false }, error.code === "23514" ? 422 : 503);
    return data ? reply({ ok: true, subscribed: true }) : reply({ ok: false }, 409);
  }
  const { data, error } = await get();
  if (error) {
    console.warn("web_push_subscription_lookup_failed", { code: error.code });
    return reply({ ok: false }, 503);
  }
  if (action === "status") return reply({ ok: true, subscribed: Boolean(data) });
  if (!data) return reply({ ok: false }, 409);
  const result = await deliverPush(sub, "test", "obsidian-test");
  if (result === "expired") {
    await db.from("web_push_subscriptions").delete().eq("owner_id", userId).eq("id", data.id);
    return reply({ ok: false }, 410);
  }
  return result === "sent" ? reply({ ok: true, subscribed: true }) : reply({ ok: false }, 503);
}