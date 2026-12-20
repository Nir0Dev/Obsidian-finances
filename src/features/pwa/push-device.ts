type Action = "subscribe" | "unsubscribe" | "test" | "status";
const ownerKey = "obsidian-push-owner";

export type PushErrorDetails = {
  code?: string;
  provider?: string;
  providerStatus?: number | null;
  reason?: string | null;
  retryAfterSeconds?: number;
};

export class PushActionError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly provider?: string;
  readonly providerStatus?: number | null;
  readonly reason?: string | null;
  readonly retryAfterSeconds?: number;

  constructor(status: number, details: PushErrorDetails = {}) {
    super("No pudimos actualizar las notificaciones.");
    this.status = status;
    this.code = details.code;
    this.provider = details.provider;
    this.providerStatus = details.providerStatus;
    this.reason = details.reason;
    this.retryAfterSeconds = details.retryAfterSeconds;
  }
}

export function decodeBase64UrlKey(key: string) {
  return Uint8Array.from(
    atob(key.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - key.length % 4) % 4)),
    char => char.charCodeAt(0),
  );
}

export function subscriptionMatchesKey(subscription: PushSubscription, publicKey: string) {
  const existing = subscription.options?.applicationServerKey;
  if (!existing) return true;
  const expected = decodeBase64UrlKey(publicKey);
  const actual = new Uint8Array(existing);
  return actual.length === expected.length && actual.every((byte, index) => byte === expected[index]);
}

export function describePushError(kind: "subscribe" | "unsubscribe" | "test", error: unknown) {
  if (error instanceof DOMException && error.name === "TimeoutError") {
    return "El envío tardó demasiado y no pudimos confirmar la respuesta del servicio.";
  }
  if (error instanceof Error && (error.message === "Worker timeout" || error.message === "No worker")) {
    return "El Service Worker no terminó de activarse. Recargá la página e intentá de nuevo.";
  }
  if (!(error instanceof PushActionError)) {
    return kind === "subscribe"
      ? "El navegador no pudo crear la suscripción de notificaciones. Verificá los permisos e intentá de nuevo."
      : "No pudimos completar la acción. Intentá de nuevo.";
  }
  if (error.status === 401) {
    return "Tu sesión venció. Volvé a iniciar sesión para configurar las notificaciones.";
  }
  if (error.status === 403) {
    return "La solicitud fue rechazada por seguridad. Recargá la página e intentá de nuevo.";
  }
  if (error.status === 400 || error.code === "invalid_subscription") {
    return "El formato de suscripción de este navegador no resultó compatible o es inválido.";
  }
  if (error.status === 409 || error.status === 410 || error.code === "subscription_expired" || error.code === "not_registered") {
    return "El registro de este dispositivo ya no está activo. Volvé a activar las notificaciones.";
  }
  if (error.status === 422 || error.code === "device_limit") {
    return "Alcanzaste el límite de dispositivos activos para esta cuenta.";
  }
  if (error.status === 429 || error.code === "rate_limited") {
    const seconds = error.retryAfterSeconds;
    if (seconds && seconds >= 120) return "Esperá dos minutos antes de enviar otra prueba.";
    if (seconds && seconds > 0) return `Esperá ${seconds} segundos antes de volver a intentar.`;
    return "Demasiados intentos seguidos. Esperá un momento antes de volver a intentar.";
  }
  if (error.status === 504 || error.code === "provider_timeout" || error.reason === "timeout") {
    return "El servicio de notificaciones del dispositivo tardó demasiado en responder y no pudimos confirmar el envío.";
  }
  if (error.status === 502 || error.code === "provider_rejected") {
    if (error.reason === "BadDeviceToken" || error.reason === "Unregistered") {
      return "El proveedor marcó este dispositivo como inválido. Desactivá y volvé a activar las notificaciones.";
    }
    if (error.reason === "BadJwtToken" || error.reason === "VapidPublicKeyMismatch" || error.reason === "InvalidProviderToken") {
      return "El proveedor rechazó las credenciales VAPID del servidor. Revisá la configuración de claves en producción.";
    }
    if (error.reason && error.reason !== "unknown") {
      return `El servicio de notificaciones del dispositivo rechazó el envío (${error.reason}).`;
    }
    return "El servicio de notificaciones del dispositivo rechazó el envío sin un motivo reconocido.";
  }
  if (error.status === 503 || error.code === "provider_unavailable") {
    return "El servicio de notificaciones no está disponible temporalmente. Intentá de nuevo en unos minutos.";
  }
  return "No pudimos completar la acción. Intentá de nuevo.";
}

export async function pushAction(action: Action, subscription: PushSubscription) {
  const response = await fetch("/api/push", {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(action === "test" ? 12_000 : 5500),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, subscription: subscription.toJSON() }),
  });
  if (!response.ok) {
    const details = await response.json().catch(() => ({})) as PushErrorDetails;
    const retryHeader = Number(response.headers.get("retry-after"));
    if (!details.retryAfterSeconds && Number.isFinite(retryHeader) && retryHeader > 0) {
      details.retryAfterSeconds = retryHeader;
    }
    throw new PushActionError(response.status, details);
  }
  return response.json() as Promise<{ ok: true; subscribed?: boolean; accepted?: boolean }>;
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
