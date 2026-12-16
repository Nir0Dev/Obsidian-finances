import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { Surface } from "@/components/surface";
import { dollarTypes, isDollarType, type DollarType } from "@/features/exchange/exchange";
import { getDollarType, getQuote } from "@/features/exchange/exchange-server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ExchangeForm } from "./exchange-form";

async function saveExchange(_: string, form: FormData) {
  "use server";
  const { userId } = await auth.protect();
  const type = form.get("dollar_type");
  if (!isDollarType(type)) return "Elegí un tipo de dólar válido.";
  try {
    const { error } = await createServerSupabaseClient().from("user_preferences")
      .upsert({ user_id: userId, dollar_type: type });
    if (error) throw error;
  } catch {
    return "No pudimos guardar la cotización.";
  }
  revalidatePath("/dashboard", "layout");
  return "Cotización guardada.";
}

export async function ExchangeSettings({ user }: { user: string }) {
  const selection = await getDollarType(createServerSupabaseClient(), user).catch(() => null);
  const quote = selection ? await getQuote(selection) : null;
  return <section aria-labelledby="exchange-title" className="mt-6">
    <Surface className="p-5 sm:p-6">
      <h2 id="exchange-title" className="text-lg">Tipo de cambio</h2>
      {selection ? <>
        <p className="mt-2 text-sm text-[var(--muted)]">Valor de venta para gastos fijos y pagos en otra moneda.</p>
        <ExchangeForm key={selection} action={saveExchange} selection={selection}
          options={Object.entries(dollarTypes) as [DollarType, string][]} />
        <p className="mt-4 text-sm text-[var(--muted)]">
          {quote ? <>
            <span className="tabular-nums text-[var(--ink)]">ARS {Number(quote.rate).toLocaleString("es-AR")} por USD</span>
            {" · "}{new Date(quote.updatedAt).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })}
            {quote.stale && " · Cotización desactualizada"}
          </> : "Cotización no disponible"}
          {" · "}<a href="https://dolarapi.com/" className="underline">DolarApi.com</a>
        </p>
      </> : <p role="status" className="mt-2 text-sm">No pudimos cargar la preferencia de cotización.</p>}
    </Surface>
  </section>;
}
