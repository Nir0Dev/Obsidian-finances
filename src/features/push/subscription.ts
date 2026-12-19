export type StoredSubscription = {endpoint: string; p256dh: string; auth_secret: string};

const endpointRules = [
  ["fcm.googleapis.com", /^\/fcm\/send\/[A-Za-z0-9_:-]+$/],
  ["updates.push.services.mozilla.com", /^\/wpush\/v[12]\/[A-Za-z0-9_-]+$/],
  ["web.push.apple.com", /^\/[A-Za-z0-9_-]+$/],
] as const;

export function trustedPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.href === value && !url.username && !url.password &&
      !url.port && !url.search && !url.hash &&
      endpointRules.some(([host, path]) => host === url.hostname && path.test(url.pathname));
  } catch {
    return false;
  }
}

export function parsePushSubscription(value: unknown, now = Date.now()) {
  if (!value || typeof value !== "object") return null;
  const { endpoint, keys, expirationTime } = value as Partial<PushSubscriptionJSON>;
  if (!trustedPushEndpoint(endpoint) ||
      !keys || !/^B[A-Za-z0-9_-]{86}$/.test(keys.p256dh ?? "") ||
      !/^[A-Za-z0-9_-]{22}$/.test(keys.auth ?? "")) return null;
  if (expirationTime != null && (typeof expirationTime !== "number" ||
     !Number.isFinite(expirationTime) || expirationTime <= now)) return null;
  return { endpoint, p256dh: keys.p256dh, auth_secret: keys.auth,
    expires_at: new Date(Math.min(expirationTime ?? Infinity, now + 90 * 86400_000)).toISOString() };
}