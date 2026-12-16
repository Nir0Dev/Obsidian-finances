import type { SupabaseClient } from "@supabase/supabase-js";
import { parseAccountId } from "../accounts/accounts.ts";
import { isIconChoice, isIconColor, type IconChoice } from "../settings/appearance.ts";

export type CategoryKind = "income" | "expense";
export type Category = { id: string; name: string; kind: CategoryKind; icon?: IconChoice | null; icon_color?: string | null; created_at: string };
export type CategoryInput = { name: string; kind: CategoryKind; icon: IconChoice; icon_color: string };
export type CategoryState = { status: "idle" | "success" | "error"; message: string };

export class CategoryDataError extends Error {
  readonly code: string;
  constructor(code: string) { super("No se pudo completar la operación de categorías"); this.code = code; }
}

export function parseCategoryInput(form: FormData, edit = false): { value: CategoryInput; id?: string } | { error: string } {
  const name = form.get("name");
  const kind = form.get("kind");
  const icon = form.get("icon");
  const iconColor = form.get("icon_color");
  const id = edit ? parseAccountId(form.get("id")) : undefined;
  if (edit && !id) return { error: "La categoría indicada no es válida." };
  if (typeof name !== "string" || !name.trim() || name.trim().length > 120) return { error: "El nombre debe tener entre 1 y 120 caracteres." };
  if (kind !== "income" && kind !== "expense") return { error: "Elegí un tipo de categoría válido." };
  if (!isIconChoice(icon) || !isIconColor(iconColor)) return { error: "Elegí un icono y color válidos." };
  return { value: { name: name.trim(), kind, icon, icon_color: iconColor }, id: id ?? undefined };
}

export async function listOwnCategories(client: SupabaseClient, userId: string): Promise<Category[]> {
  const { error: seedError } = await client.rpc("ensure_default_categories");
  if (seedError && seedError.code !== "PGRST202") throw new CategoryDataError(seedError.code);

  const rows: Category[] = [];
  for (let start = 0; ; start += 500) {
    const result = await client.from("categories").select("id,name,kind,icon,icon_color,created_at").eq("user_id", userId).order("name").order("id").range(start, start + 499);
    let data: Category[] | null = result.data as Category[] | null;
    let errorCode = result.error?.code;
    if (errorCode === "42703" || errorCode === "PGRST204") {
      const legacy = await client.from("categories").select("id,name,kind,created_at").eq("user_id", userId).order("name").order("id").range(start, start + 499);
      data = legacy.data as Category[] | null;
      errorCode = legacy.error?.code;
    }
    if (errorCode) throw new CategoryDataError(errorCode);
    rows.push(...(data ?? []));
    if (!data || data.length < 500) break;
  }
  return rows;
}

export async function createOwnCategory(client: SupabaseClient, input: CategoryInput): Promise<void> {
  const { error } = await client.from("categories").insert(input);
  if (error) throw new CategoryDataError(error.code);
}

export async function updateOwnCategory(client: SupabaseClient, _userId: string, id: string, input: CategoryInput, confirmTypeChange: boolean): Promise<number> {
  const { data, error } = await client.rpc("update_category_with_movements", {
    p_category_id: id, p_name: input.name, p_kind: input.kind,
    p_icon: input.icon, p_icon_color: input.icon_color,
    p_confirm_type_change: confirmTypeChange,
  });
  if (error) throw new CategoryDataError(error.code);
  return Number(data ?? 0);
}

export async function deleteOwnCategory(client: SupabaseClient, userId: string, id: string): Promise<void> {
  const { data, error } = await client.from("categories").delete().eq("id", id).eq("user_id", userId).select("id").maybeSingle();
  if (error) throw new CategoryDataError(error.code);
  if (!data) throw new CategoryDataError("not_found");
}

export function categoryErrorMessage(error: unknown): string {
  if (error instanceof Error && error.name === "SupabaseConfigurationError") return "Falta configurar Supabase. Revisá .env.local y reiniciá el servidor.";
  if (!(error instanceof CategoryDataError)) return "No pudimos conectar con Supabase. Intentá nuevamente.";
  if (error.code === "not_found") return "La categoría no existe o no tenés permiso.";
  if (error.code === "23505") return "Ya existe una categoría con ese nombre y tipo.";
  if (error.code === "23503") return "La categoría tiene movimientos asociados y no puede eliminarse.";
  if (error.code === "P0002") return "La categoría no existe o no tenés permiso.";
  if (error.code === "P0001") return "Confirmá el cambio de tipo y su efecto en los movimientos.";
  if (error.code === "PGRST202" || error.code === "PGRST204" || error.code === "42703") return "Falta aplicar la migración de apariencia para guardar estos cambios.";
  if (error.code === "42501") return "Tu sesión no tiene permiso. Volvé a iniciar sesión.";
  return "No pudimos guardar el cambio. Intentá nuevamente.";
}
