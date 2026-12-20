import { auth } from "@clerk/nextjs/server";
import { getVapidConfig } from "@/features/push/config";
import { deliverPush, pushDatabase } from "@/features/push/server";
import { parsePushSubscription } from "@/features/push/subscription";

const reply = (body: object, status = 200, extraHeaders?: Record<string, string>) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...extraHeaders } });

export async function GET() {
  const { userId } = await auth();
  if (!userId) return reply({ publicKey: null, enabled: false, code: "unauthorized" }, 401);
  const vapid = getVapidConfig();
  return reply({ enabled: Boolean(vapid), publicKey: vapid ? vapid.publicKey : null });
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
  if (!userId) return reply({ ok: false, code: "unauthorized" }, 401);
  if (request.headers.get("origin") !== new URL(request.url).origin ||
      request.headers.get("sec-fetch-site") === "cross-site" ||
      !/^application\/json(?:;|$)/i.test(request.headers.get("content-type") ?? "")) {
    return reply({ ok: false, code: "forbidden" }, 403);
  }
  if (!getVapidConfig()) return reply({ ok: false, code: "push_disabled" }, 503);
  const body = await smallJson(request).catch(() => null);
  const action = body?.action;
  const sub = parsePushSubscription(body?.subscription);
  if (!sub || !["subscribe", "unsubscribe", "test", "status"].includes(action)) {
    return reply({ ok: false, code: "invalid_subscription" }, 400);
  }
  const db = pushDatabase();
  const get = () => db.from("web_push_subscriptions").select("id")
    .eq("owner_id", userId).eq("session_id", sessionId ?? "").eq("endpoint", sub.endpoint).eq("p256dh", sub.p256dh).eq("auth_secret", sub.auth_secret)
    .gt("expires_at", new Date().toISOString()).maybeSingle();
  if (action === "unsubscribe") {
    const { error } = await db.from("web_push_subscriptions").delete()
      .eq("owner_id", userId).eq("endpoint", sub.endpoint).eq("p256dh", sub.p256dh).eq("auth_secret", sub.auth_secret);
    return error ? reply({ ok: false, code: "database_error" }, 503) : reply({ ok: true, subscribed: false });
  }
  if (action === "subscribe" || action === "test") {
    const { data, error } = await db.rpc("web_push_allow", { p_owner: userId, p_action: action });
    if (error) {
      console.warn("web_push_rate_check_failed", { action, code: error.code });
      return reply({ ok: false, code: "database_error" }, 503);
    }
    if (!data) {
      const retryAfterSeconds = action === "test" ? 120 : 60;
      return reply({ ok: false, code: "rate_limited", retryAfterSeconds }, 429, {
        "Retry-After": String(retryAfterSeconds),
      });
    }
  }
  if (action === "subscribe") {
    if (!sessionId) return reply({ ok: false, code: "unauthorized" }, 401);
    const { data, error } = await db.rpc("web_push_bind", { p_owner: userId, p_session: sessionId, p_endpoint: sub.endpoint,
      p_p256dh: sub.p256dh, p_auth: sub.auth_secret, p_expire: sub.expires_at });
    if (error) return reply({ ok: false, code: error.code === "23514" ? "device_limit" : "database_error" }, error.code === "23514" ? 422 : 503);
    return data ? reply({ ok: true, subscribed: true }) : reply({ ok: false, code: "subscription_conflict" }, 409);
  }
  const { data, error } = await get();
  if (error) {
    console.warn("web_push_subscription_lookup_failed", { code: error.code });
    return reply({ ok: false, code: "database_error" }, 503);
  }
  if (action === "status") return reply({ ok: true, subscribed: Boolean(data) });
  if (!data) return reply({ ok: false, code: "not_registered" }, 409);
  const delivery = await deliverPush(sub, "test", "obsidian-test");
  if (delivery.outcome === "expired") {
    await db.from("web_push_subscriptions").delete().eq("owner_id", userId).eq("id", data.id);
    return reply({
      ok: false,
      code: "subscription_expired",
      provider: delivery.provider,
      providerStatus: delivery.providerStatus,
      reason: delivery.reason,
    }, 410);
  }
  if (delivery.outcome === "sent") {
    return reply({
      ok: true,
      subscribed: true,
      accepted: true,
      provider: delivery.provider,
      providerStatus: delivery.providerStatus,
    });
  }
  if (delivery.reason === "timeout") {
    return reply({
      ok: false,
      code: "provider_timeout",
      provider: delivery.provider,
      providerStatus: delivery.providerStatus,
      reason: delivery.reason,
    }, 504);
  }
  if (delivery.outcome === "failed") {
    return reply({
      ok: false,
      code: "provider_rejected",
      provider: delivery.provider,
      providerStatus: delivery.providerStatus,
      reason: delivery.reason,
    }, 502);
  }
  return reply({
    ok: false,
    code: "provider_unavailable",
    provider: delivery.provider,
    providerStatus: delivery.providerStatus,
    reason: delivery.reason,
  }, 503);
}
