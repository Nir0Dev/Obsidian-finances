import "server-only";
import { createClient } from "@supabase/supabase-js";
import * as webPush from "web-push";
import { getVapidConfig } from "./config";
import { trustedPushEndpoint, type StoredSubscription } from "./subscription";

const KNOWN_PUSH_REASONS = new Set([
  "BadCollapseId",
  "BadDeviceToken",
  "BadExpirationDate",
  "BadJwtToken",
  "BadMessageId",
  "BadPath",
  "BadPriority",
  "BadTopic",
  "BadWebPushTopic",
  "DeviceTokenNotForTopic",
  "DuplicateHeaders",
  "ExpiredProviderToken",
  "ExpiredToken",
  "Forbidden",
  "IdleTimeout",
  "InternalServerError",
  "InvalidProviderToken",
  "InvalidPushType",
  "MethodNotAllowed",
  "MissingDeviceToken",
  "MissingProviderToken",
  "MissingTopic",
  "PayloadEmpty",
  "PayloadTooLarge",
  "ServiceUnavailable",
  "Shutdown",
  "TooManyProviderTokenUpdates",
  "TooManyRequests",
  "TopicDisallowed",
  "Unregistered",
  "VapidPublicKeyMismatch",
] as const);

const REASON_ALIASES: Record<string, string> = {
  notregistered: "Unregistered",
  mismatchsenderid: "VapidPublicKeyMismatch",
  invalidregistration: "BadDeviceToken",
  messagetoobig: "PayloadTooLarge",
  badjwttoken: "BadJwtToken",
  vapidpublickeymismatch: "VapidPublicKeyMismatch",
  badwebpushtopic: "BadWebPushTopic",
  baddevicetoken: "BadDeviceToken",
  unregistered: "Unregistered",
  toomanyrequests: "TooManyRequests",
};

export type PushOutcome = "sent" | "expired" | "failed" | "retry";

export type PushDeliveryResult = {
  outcome: PushOutcome;
  provider: string;
  providerStatus: number | null;
  reason: string | null;
};

type PushErrorLike = {
  statusCode?: unknown;
  body?: unknown;
  code?: unknown;
  name?: unknown;
  message?: unknown;
};

export function extractKnownPushReason(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const { body, code, name, message } = error as PushErrorLike;
  if (name === "TimeoutError" || code === "ETIMEDOUT" || code === "ESOCKETTIMEDOUT" ||
      (typeof message === "string" && /timed?\s*out/i.test(message))) {
    return "timeout";
  }
  if (code === "ECONNRESET" || code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "EAI_AGAIN") {
    return "network_error";
  }
  if (typeof body !== "string") return null;
  const trimmed = body.trim();
  if (!trimmed) return null;
  let candidate: string | null = null;
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as { reason?: unknown; error?: unknown };
      if (typeof parsed.reason === "string") candidate = parsed.reason.trim();
      else if (typeof parsed.error === "string") candidate = parsed.error.trim();
    } catch {
      return "unknown";
    }
  } else {
    candidate = trimmed.split(/[\r\n:]/, 1)[0]?.trim() ?? "";
  }
  if (!candidate) return "unknown";
  if (KNOWN_PUSH_REASONS.has(candidate as never)) return candidate;
  const alias = REASON_ALIASES[candidate.toLowerCase()];
  if (alias) return alias;
  return "unknown";
}

export function pushDatabase() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}

export async function deliverPush(
  s: StoredSubscription,
  kind: "test" | "due",
  topic: string,
  send: typeof webPush.sendNotification = webPush.sendNotification,
): Promise<PushDeliveryResult> {
  if (!trustedPushEndpoint(s.endpoint)) {
    return { outcome: "expired", provider: "untrusted", providerStatus: null, reason: null };
  }
  const provider = new URL(s.endpoint).hostname;
  const vapid = getVapidConfig();
  if (!vapid) {
    console.warn("web_push_delivery_failed", { operation: kind, provider, providerStatus: null, reason: "misconfigured_vapid" });
    return { outcome: "failed", provider, providerStatus: null, reason: "misconfigured_vapid" };
  }
  try {
    const isApplePush = provider === "web.push.apple.com";
    await send(
      { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth_secret } },
      JSON.stringify(kind === "test" ? {
        kind: "test", title: "Obsidian Finances", body: "Las notificaciones funcionan.", tag: "obsidian-test", url: "/dashboard/alerts",
      } : {
        kind: "due", title: "Obsidian Finances", body: "Tenés recordatorios para mañana. Abrí la app para verlos.", tag: topic, url: "/dashboard/alerts",
      }),
      {
        TTL: kind === "test" ? 60 : 300,
        ...(isApplePush ? {} : { topic }),
        timeout: 5000,
        urgency: kind === "test" ? "high" : "normal",
        contentEncoding: "aes128gcm",
        vapidDetails: {
          subject: vapid.contact,
          publicKey: vapid.publicKey,
          privateKey: vapid.privateKey,
        },
      },
    );
    return { outcome: "sent", provider, providerStatus: 201, reason: null };
  } catch (error) {
    const rawStatus = (error as PushErrorLike).statusCode;
    const providerStatus = typeof rawStatus === "number" ? rawStatus : null;
    const reason = extractKnownPushReason(error);
    const outcome: PushOutcome = providerStatus === 404 || providerStatus === 410
      ? "expired"
      : providerStatus && providerStatus !== 429 && providerStatus < 500
        ? "failed"
        : "retry";
    // Never log the raw error or raw body: they can contain the endpoint or request credentials.
    console.warn("web_push_delivery_failed", {
      operation: kind,
      provider,
      providerStatus,
      reason,
      outcome,
    });
    return { outcome, provider, providerStatus, reason };
  }
}
