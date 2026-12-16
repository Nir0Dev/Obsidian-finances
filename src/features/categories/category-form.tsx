"use client";

import { DialogSuccess } from "@/components/dialog-success";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import type { Category, CategoryKind, CategoryState } from "@/features/categories/categories";
import { clearValidControl, FormFeedback, markInvalidControl } from "@/components/form-feedback";
import { createCategoryAction, deleteCategoryAction, updateCategoryAction } from "./actions";
import { AppearanceFields } from "../settings/appearance-fields";
import { categoryIcon } from "../settings/settings-icon";

const initial: CategoryState = { status: "idle", message: "" };
const control = "mt-2 w-full rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-2.5 text-sm text-white outline-none focus:border-white/40";

export function CategoryForm({ category, initialKind = "expense", onCreated }: { category?: Category; initialKind?: CategoryKind; onCreated?: () => void }) {
  const [state, action] = useActionState(category ? updateCategoryAction : createCategoryAction, initial);
  const form = useRef<HTMLFormElement>(null);
  const feedbackId = useId();
  const [kind, setKind] = useState<CategoryKind>(category?.kind ?? initialKind);
  const onCreatedRef = useRef(onCreated);
  useEffect(() => { onCreatedRef.current = onCreated; }, [onCreated]);
  useEffect(() => {
    if (!category && state.status === "success") {
      form.current?.reset();
      onCreatedRef.current?.();
    }
  }, [category, state]);
  return <form action={action} ref={form} aria-describedby={state.status === "error" ? feedbackId : undefined} onInvalid={markInvalidControl} onInput={clearValidControl} className="space-y-4">
    {category && <input type="hidden" name="id" value={category.id} />}
    <label className="block"><span className="text-xs text-[var(--muted)]">Nombre</span><input className={control} name="name" required maxLength={120} defaultValue={category?.name} placeholder="Ej. Supermercado" /></label>
    {onCreated && !category ? <input type="hidden" name="kind" value={initialKind} /> : <label className="block"><span className="text-xs text-[var(--muted)]">Tipo</span><select className={control} name="kind" value={kind} onChange={event => setKind(event.target.value as CategoryKind)}><option value="expense">Egreso</option><option value="income">Ingreso</option></select></label>}
    <AppearanceFields initialIcon={category ? categoryIcon(category) : kind} initialColor={category?.icon_color ?? "#898781"} />
    {category && kind !== category.kind && <label className="flex gap-2 text-sm text-[var(--muted)]"><input type="checkbox" name="confirm_type_change" value="yes" required /><span>Confirmo que los movimientos de esta categoría pasarán a ser {kind === "income" ? "ingresos" : "egresos"} y cambiarán los saldos históricos.</span></label>}
    <div className="flex flex-wrap items-center gap-3"><Submit label={category ? "Guardar cambios" : "Crear categoría"} creating={!category} /><FormFeedback id={feedbackId} state={state} closeOnSuccess={!onCreated} /></div>
  </form>;
}

export function DeleteCategory({ id }: { id: string }) {
  const [state, action] = useActionState(deleteCategoryAction, initial);

  return (
    <form action={action} className="space-y-4"><DialogSuccess state={state} />
      <input type="hidden" name="id" value={id} />
      <p className="text-sm text-[var(--muted)]">
        Solo se puede eliminar una categoría sin movimientos.
      </p>
      <Submit label="Confirmar eliminación" />
      <p role="status" className="text-xs text-[var(--negative)]">
        {state.message}
      </p>
    </form>
  );
}

function Submit({ label, creating = false }: { label: string; creating?: boolean }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className={`button-primary ${creating ? "button-create" : ""} disabled:opacity-60`}>{pending ? "Guardando…" : label}</button>;
}
