import "server-only";
import { connection } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isDollarType, type DollarType } from "./exchange";

export type Quote = { type: DollarType; rate: string; updatedAt: string; stale: boolean };
const lastQuotes = new Map<DollarType, Quote>();

export async function getDollarType(client: SupabaseClient, user: string): Promise<DollarType> {
  const { data, error } = await client.from("user_preferences")
    .select("dollar_type").eq("user_id", user).maybeSingle();
  if (error) throw error;
  return isDollarType(data?.dollar_type) ? data.dollar_type : "oficial";
}

export async function getQuote(type: DollarType): Promise<Quote | null> {
  await connection();
  try {
    const response = await fetch("https://dolarapi.com/v1/dolares", {
      next: { revalidate: 300 }, signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error("DolarApi no disponible");
    const rows = await response.json() as { casa: string; moneda: string; venta: unknown; fechaActualizacion: string }[];
    const row = rows.find(item => item.casa === type && item.moneda === "USD");
    const rate = String(row?.venta);
    if (!row || !/^\d{1,10}(?:\.\d{1,8})?$/.test(rate) || Number(rate) <= 0 || !Number.isFinite(Date.parse(row.fechaActualizacion))) {
      throw new Error("Cotización inválida");
    }
    const quote = { type, rate, updatedAt: row.fechaActualizacion, stale: Date.now() - Date.parse(row.fechaActualizacion) > 86400000 };
    lastQuotes.set(type, quote);
    return quote;
  } catch {
    const last = lastQuotes.get(type);
    return last ? { ...last, stale: true } : null;
  }
}
