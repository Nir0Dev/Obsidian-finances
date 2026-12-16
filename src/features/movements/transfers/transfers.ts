import type { SupabaseClient } from "@supabase/supabase-js";
import { parseAccountId } from "../../accounts/accounts.ts";
import { decimalToCents, parsePositiveAmount } from "../../../lib/money.ts";

export type Transfer = {
  id: string; account_id: string | null; transfer_account_id: string | null; currency_code: string;
  amount: string; note: string | null; occurred_at: string; created_at: string;
};
export type TransferInput = Pick<Transfer, "id" | "amount" | "note" | "occurred_at"> & { account_id: string; transfer_account_id: string };
export type TransferState = { status: "idle" | "success" | "error"; message: string };

export class TransferDataError extends Error {
  readonly code: string;
  constructor(code: string) { super("No se pudo completar la transferencia"); this.code = code; }
}

export function parseTransferInput(form: FormData): { value: TransferInput } | { error: string } {
  const id = parseAccountId(form.get("id"));
  const account_id = parseAccountId(form.get("account_id"));
  const transfer_account_id = parseAccountId(form.get("transfer_account_id"));
  const amount = parsePositiveAmount(form.get("amount"));
  const rawDate = form.get("occurred_at");
  const note = form.get("note");
  if (!id) return { error: "La solicitud de transferencia no es válida." };
  if (!account_id || !transfer_account_id || account_id === transfer_account_id) return { error: "Elegí dos cuentas diferentes y válidas." };
  if (!amount) return { error: "Ingresá un importe positivo con hasta dos decimales." };
  if (typeof rawDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(rawDate) || !Number.isFinite(Date.parse(`${rawDate}T12:00:00Z`)) || new Date(`${rawDate}T12:00:00Z`).toISOString().slice(0, 10) !== rawDate) return { error: "Elegí una fecha válida." };
  if (typeof note !== "string" || note.trim().length > 240) return { error: "La descripción puede tener hasta 240 caracteres." };
  return { value: { id, account_id, transfer_account_id, amount, note: note.trim() || null, occurred_at: `${rawDate}T12:00:00-03:00` } };
}

export async function createOwnTransfer(client: SupabaseClient, userId: string, input: TransferInput): Promise<"created" | "already_saved"> {
  const [source, target] = await Promise.all([
    client.from("accounts").select("id,currency_code").eq("id", input.account_id).eq("user_id", userId).maybeSingle(),
    client.from("accounts").select("id,currency_code").eq("id", input.transfer_account_id).eq("user_id", userId).maybeSingle(),
  ]);
  if (source.error) throw new TransferDataError(source.error.code);
  if (target.error) throw new TransferDataError(target.error.code);
  if (!source.data || !target.data) throw new TransferDataError("account_missing");
  if (source.data.currency_code !== target.data.currency_code) throw new TransferDataError("currency_mismatch");

  const payload = { ...input, kind: "transfer", currency_code: source.data.currency_code, category_id: null };
  const { error } = await client.from("transactions").insert(payload);
  if (!error) return "created";
  if (error.code !== "23505") throw new TransferDataError(error.code);

  // Un reintento con el mismo UUID solo cuenta como éxito si coincide con nuestra transferencia previa.
  const previous = await client.from("transactions")
    .select("id,kind,account_id,transfer_account_id,currency_code,amount::text,note,occurred_at")
    .eq("id", input.id).eq("user_id", userId).eq("kind", "transfer").maybeSingle();
  if (previous.error) throw new TransferDataError(previous.error.code);
  const row = previous.data;
  if (row && row.account_id === input.account_id && row.transfer_account_id === input.transfer_account_id
    && row.currency_code === payload.currency_code && decimalToCents(row.amount) === decimalToCents(input.amount)
    && row.note === input.note && Date.parse(row.occurred_at) === Date.parse(input.occurred_at)) return "already_saved";
  throw new TransferDataError("conflict");
}

export async function listOwnTransfers(client: SupabaseClient, userId: string, period?: { from: string; to: string }, unassigned = false): Promise<Transfer[]> {
  let query = client.from("transactions")
    .select("id,account_id,transfer_account_id,currency_code,amount::text,note,occurred_at,created_at")
    .eq("user_id", userId).eq("kind", "transfer");
  if (unassigned) query = query.or("account_id.is.null,and(kind.eq.transfer,transfer_account_id.is.null)");
  if (period) query = query.gte("occurred_at", period.from).lt("occurred_at", period.to);
  const { data, error } = await query.order("occurred_at", { ascending: false }).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(100);
  if (error) throw new TransferDataError(error.code);
  return (data ?? []) as Transfer[];
}

export function transferErrorMessage(error: unknown): string {
  if (error instanceof Error && error.name === "SupabaseConfigurationError") return "Falta configurar Supabase. Revisá .env.local y reiniciá el servidor.";
  if (!(error instanceof TransferDataError)) return "No pudimos conectar con Supabase. Intentá nuevamente.";
  if (error.code === "account_missing") return "Una cuenta no existe o no tenés permiso para usarla.";
  if (error.code === "currency_mismatch") return "Las dos cuentas deben tener la misma moneda.";
  if (error.code === "conflict") return "Esta solicitud ya se usó para otra transferencia. Recargá la página.";
  if (error.code === "23503" || error.code === "23514") return "La transferencia no cumple las restricciones de cuentas o moneda.";
  if (error.code === "42501") return "Tu sesión no tiene permiso. Volvé a iniciar sesión.";
  return "No pudimos guardar la transferencia. Intentá nuevamente.";
}
