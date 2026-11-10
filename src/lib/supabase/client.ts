import { createClient } from "@supabase/supabase-js";

export class SupabaseConfigurationError extends Error {
  name = "SupabaseConfigurationError";
}

export function createClerkSupabaseClient(getToken: () => Promise<string | null>) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) {
    throw new SupabaseConfigurationError("Faltan la URL o la clave pública de Supabase");
  }

  return createClient(url, key, { accessToken: getToken });
}
