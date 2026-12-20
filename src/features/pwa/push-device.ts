type Action = "subscribe" | "unsubscribe" | "test" | "status";
const ownerKey = "obsidian-push-owner";

export class PushActionError extends Error {
  constructor(readonly status: number) { super("No pudimos actualizar las notificaciones."); }
}

export async function pushAction(action: Action, subscription: PushSubscription) {
  const response = await fetch("/api/push", {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(action === "test" ? 12_000 : 5500),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, subscription: subscription.toJSON() }),
  });
  if (!response.ok) throw new PushActionError(response.status);
  return response.json() as Promise<{ ok: true; subscribed?: boolean }>;
}

export function readPushOwner() {
  try { return localStorage.getItem(ownerKey); } catch { return null; }
}

export function writePushOwner(value?: string) {
  try {
    if (value) localStorage.setItem(ownerKey, value);
    else localStorage.removeItem(ownerKey);
  } catch {}
}

export async function disconnectPushDevice(unlink: boolean) {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration("/");
  if (!registration?.active || new URL(registration.active.scriptURL).pathname !== "/obsidian-worker.js") return;
  const subscription = await registration.pushManager?.getSubscription();
  if (subscription) {
    try { if (unlink) await pushAction("unsubscribe", subscription); }
    finally { await subscription.unsubscribe(); writePushOwner(); }
  }
  for (const notification of await registration.getNotifications()) notification.close();
}
