import "server-only";
import { createClient } from "@supabase/supabase-js";
import * as webPush from "web-push";
import { trustedPushEndpoint, type StoredSubscription } from "./subscription";

export function pushDatabase() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}

export async function deliverPush(s: StoredSubscription, kind: "test" | "due", topic: string) {
  if (!trustedPushEndpoint(s.endpoint)) return "expired";
  try {
    await webPush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth_secret } },
      JSON.stringify(kind === "test" ? {
        kind: "test", title: "Obsidian Finances", body: "Las notificaciones funcionan.", tag: "obsidian-test", url: "/dashboard/alerts",
      } : {
        kind: "due", title: "Obsidian Finances", body: "Tenés recordatorios para mañana. Abrí la app para verlos.", tag: topic, url: "/dashboard/alerts",
      }), {
        TTL: kind === "test" ? 60 : 300,
        topic, timeout: 5000,
        vapidDetails: { subject: process.env.PUSH_VAPID_CONTACT!,
          publicKey: process.env.PUSH_VAPID_PUBLIC_KEY!, privateKey: process.env.PUSH_VAPID_PRIVATE_KEY! },
      });
    return "sent";
  } catch (error) {
    const status = (error as {statusCode?: number}).statusCode;
    // Never log the raw error: it can contain the endpoint and request credentials.
    console.warn("web_push_delivery_failed", {
      kind,
      provider: new URL(s.endpoint).hostname,
      status: typeof status === "number" ? status : null,
    });
    if (status === 404 || status === 410) return "expired";
    return status && status !== 429 && status < 500 ? "failed" : "retry";
  }
}