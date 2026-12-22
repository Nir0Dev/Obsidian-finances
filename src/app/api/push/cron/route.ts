import { clerkClient } from "@clerk/nextjs/server";
import { timingSafeEqual } from "node:crypto";
import { isPushEnabled } from "@/features/push/config";
import { deliverPush, pushDatabase } from "@/features/push/server";
import type { StoredSubscription } from "@/features/push/subscription";

export const maxDuration = 30;
type OwnedSubscription = StoredSubscription & { owner_id: string; session_id: string };
type Claim = { subscription_id: string; day: string; token: string; attempt: number };

function cronAuthorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32) return false;
  const expected = Buffer.from("Bearer " + secret);
  const header = Buffer.from(request.headers.get("authorization") ?? "");
  return header.length === expected.length && timingSafeEqual(header, expected);
}

export async function GET(request: Request) {
  const out = (body: object, status = 200) =>
    Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (!cronAuthorized(request)) return out({ ok: false }, 401);
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return out({ ok: false }, 503);
  const db = pushDatabase();
  const periods = await db.rpc("sync_fixed_expense_periods_daily");
  if (periods.error) return out({ ok: false }, 503);
  if (process.env.ALERT_INBOX_ENABLED === "0") {
    if (!isPushEnabled()) return out({ ok: true });
  } else {
    const generated = await db.rpc("alert_inbox_generate");
    if (generated.error) {
      console.warn("alert_inbox_generation_failed", { code: generated.error.code });
      return out({ ok: false }, 503);
    }
    if (!isPushEnabled()) return out({ ok: true, generated: generated.data, push: false });
  }
  const inbox = process.env.ALERT_INBOX_ENABLED !== "0";
  const claims = await db.rpc(inbox ? "alert_inbox_claim" : "web_push_claim");
  if (claims.error) return out({ ok: false }, 503);
  const work = (claims.data ?? []) as Claim[];
  const clerk = work.length ? await clerkClient() : null;
  const workOne = async (job: Claim) => {
    const ready = await db.rpc(inbox ? "alert_inbox_recheck" : "web_push_recheck", { p_id: job.subscription_id, p_day: job.day, p_token: job.token });
    if (ready.error) return false;
    const sub = (ready.data as OwnedSubscription[] | null)?.[0];
    // If the browser signed out, do not deliver the former account's notifications.
    let result: "sent" | "expired" | "failed" | "retry" | "skipped" = "skipped";
    if (sub) {
      try {
        const session = await clerk!.sessions.getSession(sub.session_id);
        if (session.status !== "active" || session.userId !== sub.owner_id) result = "expired";
        else {
          // Clerk can take time, so recheck obligation and the bound session again just before sending.
          const current = await db.rpc(inbox ? "alert_inbox_recheck" : "web_push_recheck", { p_id: job.subscription_id, p_day: job.day, p_token: job.token });
          const active = (current.data as OwnedSubscription[] | null)?.[0];
          if (current.error) return false;
          if (active?.session_id === sub.session_id && active.owner_id === sub.owner_id) {
            const delivery = await deliverPush(active, "due", "obsidian-" + job.day);
            result = delivery.outcome;
          }
        }
      } catch (err) {
        result = (err as { status?: number }).status === 404 ? "expired" : "retry";
      }
    }
    if (result === "expired") {
      return !(await db.from("web_push_subscriptions").delete().eq("id", job.subscription_id).eq("session_id", sub?.session_id ?? "")).error;
    }
    return !(await db.from("web_push_delivery").update({
      done: result !== "retry" || job.attempt >= 3,
      next_at: new Date(Date.now() + job.attempt * 2 * 60_000).toISOString(),
    }).eq("subscription_id", job.subscription_id).eq("local_day", job.day).eq("lease_id", job.token)).error;
  };
  let ok = true;
  for (let i = 0; i < work.length; i += 5) {
    if ((await Promise.all(work.slice(i, i + 5).map(workOne))).some(result => !result)) ok = false;
  }
  return out({ ok }, ok ? 200 : 503);
}
