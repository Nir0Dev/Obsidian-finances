import type { SupabaseClient } from "@supabase/supabase-js";
import { isDollarType, type DollarType } from "../exchange/exchange.ts";

export type ProfileCurrency = "ARS" | "USD";

export type UserProfile = {
  user_id: string;
  dollar_type: DollarType;
  default_currency: ProfileCurrency;
  timezone: string;
  created_at?: string;
  updated_at?: string;
};

export const DEFAULT_PROFILE_CONFIG: Omit<UserProfile, "user_id"> = {
  dollar_type: "oficial",
  default_currency: "ARS",
  timezone: "America/Argentina/Buenos_Aires",
};

export function normalizeProfile(
  userId: string,
  row?: Partial<Record<string, unknown>> | null,
): UserProfile {
  const timezone = typeof row?.timezone === "string" ? row.timezone.trim() : "";
  return {
    user_id: userId,
    dollar_type: isDollarType(row?.dollar_type)
      ? row.dollar_type
      : DEFAULT_PROFILE_CONFIG.dollar_type,
    default_currency:
      row?.default_currency === "USD" ? "USD" : DEFAULT_PROFILE_CONFIG.default_currency,
    timezone:
      timezone.length > 0 && timezone.length <= 64
        ? timezone
        : DEFAULT_PROFILE_CONFIG.timezone,
    ...(typeof row?.created_at === "string" ? { created_at: row.created_at } : {}),
    ...(typeof row?.updated_at === "string" ? { updated_at: row.updated_at } : {}),
  };
}

export async function getOwnProfile(
  client: SupabaseClient,
  userId: string,
): Promise<UserProfile> {
  const { data, error } = await client
    .from("profiles")
    .select("user_id,dollar_type,default_currency,timezone,created_at,updated_at")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    if (error.code === "PGRST205" || error.code === "42P01") {
      const legacy = await client
        .from("user_preferences")
        .select("dollar_type")
        .eq("user_id", userId)
        .maybeSingle();
      if (legacy.error) throw legacy.error;
      return normalizeProfile(userId, legacy.data);
    }
    throw error;
  }

  return normalizeProfile(userId, data);
}

export async function ensureOwnProfile(
  client: SupabaseClient,
  userId: string,
): Promise<UserProfile> {
  const { data, error } = await client.rpc("ensure_user_profile");
  if (error) throw error;
  return normalizeProfile(userId, data as Partial<Record<string, unknown>> | null);
}

export async function saveProfileDollarType(
  client: SupabaseClient,
  userId: string,
  dollarType: DollarType,
): Promise<void> {
  const { error } = await client
    .from("profiles")
    .upsert({ user_id: userId, dollar_type: dollarType }, { onConflict: "user_id" });
  if (error) throw error;
}

export async function saveProfileCurrency(
  client: SupabaseClient,
  userId: string,
  currency: ProfileCurrency,
): Promise<void> {
  await ensureOwnProfile(client, userId);
  const { error } = await client
    .from("profiles")
    .update({ default_currency: currency })
    .eq("user_id", userId)
    .select("user_id")
    .single();
  if (error) throw error;
}
