import type { SupabaseClient } from "@supabase/supabase-js";
import { parseAccountId } from "./accounts.ts";

export type CategoryKind = "income" | "expense";
export type Category = { id: string; name: string; kind: CategoryKind; created_at: string };
export type CategoryInput = { name: string; kind: CategoryKind };
export type CategoryState = { status: "idle" | "success" | "error"; message: string };

export class CategoryDataError extends Error {
  readonly code: string;
  constructor(code: string) { super("No se pudo completar la operación de categorías"); this.code = code; }
}

export function parseCategoryInput(form: FormData, edit = false): { value: CategoryInput; id?: string } | { error: string } {
  const name = form.get("name");
  const kind = form.get("kind");
  const id = edit ? parseAccountId(form.get("id")) : undefined;
  if (edit && !id) return { error: "La categoría indicada no es válida." };
  if (typeof name !== "string" || !name.trim() || name.trim().length > 120) return { error: "El nombre debe tener entre 1 y 120 caracteres." };
  if (kind !== "income" && kind !== "expense") return { error: "Elegí un tipo de categoría válido." };
  return { value: { name: name.trim(), kind }, id: id ?? undefined };
}

export async function listOwnCategories(client: SupabaseClient, userId: string): Promise<Category[]> {
  const rows: Category[] = [];
  for (let start = 0; ; start += 500) {
    const { data, error } = await client.from("categories").select("id,name,kind,created_at").eq("user_id", userId).order("name").order("id").range(start, start + 499);
    if (error) throw new CategoryDataError(error.code);
    rows.push(...((data ?? []) as Category[]));
    if (!data || data.length < 500) break;
  }
  return rows;
}

export async function createOwnCategory(client: SupabaseClient, input: CategoryInput): Promise<void> {
  const { error } = await client.from("categories").insert(input);
  if (error) throw new CategoryDataError(error.code);
}

export async function updateOwnCategory(client: SupabaseClient, userId: string, id: string, input: CategoryInput): Promise<void> {
  const { data, error } = await client.from("categories").update({ name: input.name }).eq("id", id).eq("user_id", userId).eq("kind", input.kind).select("id").maybeSingle();
  if (error) throw new CategoryDataError(error.code);
  if (!data) throw new CategoryDataError("not_found");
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
  if (error.code === "42501") return "Tu sesión no tiene permiso. Volvé a iniciar sesión.";
  return "No pudimos guardar el cambio. Intentá nuevamente.";
}
