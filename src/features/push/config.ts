import { createECDH } from "node:crypto";

export type VapidConfig = {
  publicKey: string;
  privateKey: string;
  contact: string;
};

export type VapidValidationResult =
  | { ok: true; config: VapidConfig }
  | { ok: false; issue: "missing_env" | "invalid_public_key" | "invalid_private_key" | "key_mismatch" | "invalid_contact" };

const publicKeyPattern = /^B[A-Za-z0-9_-]{86}$/;
const privateKeyPattern = /^[A-Za-z0-9_-]{43}$/;

function validContact(value: string) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol === "mailto:") return Boolean(parsed.pathname && parsed.pathname.includes("@"));
    if (parsed.protocol === "https:") return parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1";
    return false;
  } catch {
    return false;
  }
}

export function validateVapidConfig(env: Record<string, string | undefined> = process.env): VapidValidationResult {
  const publicKey = (env.PUSH_VAPID_PUBLIC_KEY ?? "").trim();
  const privateKey = (env.PUSH_VAPID_PRIVATE_KEY ?? "").trim();
  const contact = (env.PUSH_VAPID_CONTACT ?? "").trim();
  if (!publicKey || !privateKey || !contact || !env.SUPABASE_SERVICE_ROLE_KEY || !env.NEXT_PUBLIC_SUPABASE_URL) {
    return { ok: false, issue: "missing_env" };
  }
  if (!publicKeyPattern.test(publicKey)) return { ok: false, issue: "invalid_public_key" };
  if (!privateKeyPattern.test(privateKey)) return { ok: false, issue: "invalid_private_key" };
  if (!validContact(contact)) return { ok: false, issue: "invalid_contact" };
  try {
    const privateBytes = Buffer.from(privateKey, "base64url");
    if (privateBytes.length !== 32) return { ok: false, issue: "invalid_private_key" };
    const curve = createECDH("prime256v1");
    curve.setPrivateKey(privateBytes);
    const derived = curve.getPublicKey().toString("base64url");
    if (derived !== publicKey) return { ok: false, issue: "key_mismatch" };
  } catch {
    return { ok: false, issue: "invalid_private_key" };
  }
  return { ok: true, config: { publicKey, privateKey, contact } };
}

export function getVapidConfig(env: Record<string, string | undefined> = process.env): VapidConfig | null {
  const result = validateVapidConfig(env);
  return result.ok ? result.config : null;
}

export function isPushEnabled(env: Record<string, string | undefined> = process.env) {
  return validateVapidConfig(env).ok;
}
