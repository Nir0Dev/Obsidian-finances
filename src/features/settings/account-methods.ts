import type { SupabaseClient } from "@supabase/supabase-js";
import { isIconChoice, isIconColor, type IconChoice } from "./appearance.ts";
import type { AccountKind } from "../accounts/accounts.ts";

export type AccountMethodKind = Extract<AccountKind, "cash" | "bank" | "wallet" | "other">;

export const accountMethodKindLabels: Record<AccountMethodKind, string> = {
  cash: "Efectivo",
  bank: "Banco",
  wallet: "Billetera virtual",
  other: "Otra",
};

export type AccountMethod = {
  id: string;
  name: string;
  kind: AccountMethodKind;
  icon: IconChoice;
  icon_color: string;
  created_at?: string;
};

export type AccountMethodInput = {
  name: string;
  kind: AccountMethodKind;
  icon: IconChoice;
  icon_color: string;
};

export type AccountMethodState = {
  status: "idle" | "success" | "error";
  message: string;
  method?: AccountMethod;
};

export class AccountMethodError extends Error {
  readonly code: string;

  constructor(code: string) {
    super("No se pudo completar la operación de métodos de pago");
    this.code = code;
  }
}

const METHOD_KINDS: AccountMethodKind[] = ["cash", "bank", "wallet", "other"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isAccountMethodKind(value: unknown): value is AccountMethodKind {
  return typeof value === "string" && METHOD_KINDS.includes(value as AccountMethodKind);
}

export function parseAccountMethodId(value: FormDataEntryValue | null): string | null {
  return typeof value === "string" && UUID.test(value) ? value : null;
}

export function parseAccountMethod(form: FormData, edit = false):
  | { value: AccountMethodInput; id?: string }
  | { error: string } {
  const name = form.get("name");
  const kind = form.get("kind");
  const icon = form.get("icon");
  const iconColor = form.get("icon_color");
  const id = edit ? parseAccountMethodId(form.get("id")) : undefined;
  if (edit && !id) return { error: "El método indicado no es válido." };
  if (typeof name !== "string" || !name.trim() || name.trim().length > 120) {
    return { error: "El nombre debe tener entre 1 y 120 caracteres." };
  }
  if (!isAccountMethodKind(kind)) return { error: "Elegí un tipo de método válido." };
  if (!isIconChoice(icon) || !isIconColor(iconColor)) return { error: "Elegí un icono y color válidos." };
  return {
    value: { name: name.trim(), kind, icon, icon_color: iconColor },
    id: id ?? undefined,
  };
}

export async function listAccountMethods(client: SupabaseClient, userId: string): Promise<AccountMethod[]> {
  const { data, error } = await client
    .from("account_methods")
    .select("id,name,kind,icon,icon_color,created_at")
    .eq("user_id", userId)
    .order("name")
    .order("id");
  if (error && error.code !== "PGRST205" && error.code !== "42P01") {
    throw new AccountMethodError(error.code);
  }
  return (data ?? []) as AccountMethod[];
}

export async function createAccountMethod(client: SupabaseClient, input: AccountMethodInput): Promise<AccountMethod> {
  const { data, error } = await client
    .from("account_methods")
    .insert(input)
    .select("id,name,kind,icon,icon_color,created_at")
    .single();
  if (error) throw new AccountMethodError(error.code);
  if (!data) throw new AccountMethodError("not_found");
  return data as AccountMethod;
}

export async function updateAccountMethod(
  client: SupabaseClient,
  userId: string,
  id: string,
  input: AccountMethodInput,
): Promise<void> {
  const { data, error } = await client
    .from("account_methods")
    .update(input)
    .eq("id", id)
    .eq("user_id", userId)
    .select("id")
    .maybeSingle();
  if (error) throw new AccountMethodError(error.code);
  if (!data) throw new AccountMethodError("not_found");
}

export async function deleteAccountMethod(client: SupabaseClient, userId: string, id: string): Promise<void> {
  const { data, error } = await client
    .from("account_methods")
    .delete()
    .eq("id", id)
    .eq("user_id", userId)
    .select("id")
    .maybeSingle();
  if (error) throw new AccountMethodError(error.code);
  if (!data) throw new AccountMethodError("not_found");
}

export function accountMethodErrorMessage(error: unknown): string {
  if (error instanceof Error && error.name === "SupabaseConfigurationError") {
    return "Falta configurar Supabase. Revisá .env.local y reiniciá el servidor.";
  }
  if (!(error instanceof AccountMethodError)) return "No pudimos conectar con Supabase. Intentá nuevamente.";
  if (error.code === "not_found" || error.code === "P0002") return "El método no existe o no tenés permiso.";
  if (error.code === "23505") return "Ya tenés un método de pago con ese nombre.";
  if (error.code === "42501") return "Tu sesión no tiene permiso. Volvé a iniciar sesión.";
  if (error.code === "PGRST205" || error.code === "42P01" || error.code === "PGRST204" || error.code === "42703") {
    return "Falta aplicar la migración de métodos de pago.";
  }
  return "No pudimos guardar el método. Intentá nuevamente.";
}
