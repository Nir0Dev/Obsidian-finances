import Link from "next/link";
import { auth } from "@clerk/nextjs/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function UnassignedMovementsAlert() {
  const { userId } = await auth.protect();
  let pending = 0;
  let failed = false;
  try {
    const { count, error } = await createServerSupabaseClient().from("transactions")
      .select("id", { count: "exact", head: true }).eq("user_id", userId)
      .or("account_id.is.null,and(kind.eq.transfer,transfer_account_id.is.null)");
    failed = !!error;
    pending = count ?? 0;
  } catch {
    failed = true;
  }
    if (failed || !pending) return null;
    return <aside aria-label="Movimientos pendientes de asignar" className="unassigned-banner mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] p-4 text-sm">
      <p>Tenés {pending} movimientos sin método de pago. Asignales una cuenta para completar sus datos.</p>
      <Link href="/dashboard/transactions?metodo=sin-asignar" className="min-h-11 content-center font-medium text-[var(--action)] underline">Revisar movimientos</Link>
    </aside>;
}
