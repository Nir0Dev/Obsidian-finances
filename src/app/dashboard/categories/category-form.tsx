"use client";

import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import type { Category, CategoryState } from "@/lib/categories";
import { createCategoryAction, deleteCategoryAction, updateCategoryAction } from "./actions";

const initial: CategoryState = { status: "idle", message: "" };
const control = "mt-2 w-full rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-2.5 text-sm text-white outline-none focus:border-white/40";

export function CategoryForm({ category }: { category?: Category }) {
  const [state, action] = useActionState(category ? updateCategoryAction : createCategoryAction, initial);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (!category && state.status === "success") form.current?.reset(); }, [category, state]);
  return <form action={action} ref={form} className="space-y-4">
    {category && <input type="hidden" name="id" value={category.id} />}
    <label className="block"><span className="text-xs text-[var(--muted)]">Nombre</span><input className={control} name="name" required maxLength={120} defaultValue={category?.name} placeholder="Ej. Supermercado" /></label>
    {category ? <input type="hidden" name="kind" value={category.kind} /> : <label className="block"><span className="text-xs text-[var(--muted)]">Tipo</span><select className={control} name="kind"><option value="expense">Gasto</option><option value="income">Ingreso</option></select></label>}
    <div className="flex flex-wrap items-center gap-3"><Submit label={category ? "Guardar nombre" : "Crear categoría"} /><p role="status" className={`text-xs ${state.status === "error" ? "text-[var(--negative)]" : "text-[var(--positive)]"}`}>{state.message}</p></div>
  </form>;
}

export function DeleteCategory({ id }: { id: string }) {
  const [state, action] = useActionState(deleteCategoryAction, initial);
  return <details><summary className="cursor-pointer text-xs text-[var(--negative)]">Eliminar</summary><form action={action} className="mt-3 space-y-3 rounded-md border border-[var(--line)] p-3"><input type="hidden" name="id" value={id} /><p className="text-xs text-[var(--muted)]">Solo se puede eliminar si no tiene movimientos.</p><Submit label="Confirmar eliminación" /><p role="status" className="text-xs text-[var(--negative)]">{state.message}</p></form></details>;
}

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className="button-primary disabled:opacity-60">{pending ? "Guardando…" : label}</button>;
}
