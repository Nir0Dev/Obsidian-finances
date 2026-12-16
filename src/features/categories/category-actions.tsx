"use client";

import { useRef, useState } from "react";
import type { Category } from "@/features/categories/categories";
import { closeDialogOnBackdropClick } from "@/lib/dialog";
import { categoryIcon, SettingsIcon } from "../settings/settings-icon";
import { iconChipBackground } from "@/features/settings/appearance";
import { CategoryForm, DeleteCategory } from "./category-form";

type Panel = "create" | "edit" | "delete" | null;

export function CategoryActions({ category }: { category?: Category }) {
  const [panel, setPanel] = useState<Panel>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  const menuTrigger = useRef<HTMLElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = category
    ? `category-dialog-${category.id}`
    : "new-category-dialog";
  const displayColor = category?.icon_color ?? (category?.kind === "income" ? "#1baf7a" : "#eda100");

  function openPanel(next: Exclude<Panel, null>) {
    menu.current?.removeAttribute("open");
    setPanel(next);
    dialog.current?.showModal();
  }

  return (
    <>
      {category ? (
        <div className="flex min-h-12 items-center gap-2 px-3">
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-md" style={{ color: displayColor, backgroundColor: iconChipBackground(displayColor) }}><SettingsIcon name={categoryIcon(category)} className="size-5 shrink-0" /></span>
          <p className="min-w-0 py-2 text-sm font-medium text-[var(--ink)] [overflow-wrap:anywhere]">{category.name}</p>
          <button
            type="button"
            aria-label={`Editar ${category.name}`}
            onClick={() => openPanel("edit")}
            className="ml-auto flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--raised)] hover:text-[var(--ink)]"
          >
            <SettingsIcon name="edit" className="size-4" />
          </button>
          <details ref={menu} className="relative shrink-0">
            <summary
              ref={menuTrigger}
              aria-label={`Acciones de ${category.name}`}
              className="flex min-h-11 min-w-11 cursor-pointer list-none items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--raised)] hover:text-[var(--ink)]"
            >
              <SettingsIcon name="menu" className="size-5" />
            </summary>
            <div className="absolute bottom-full right-0 z-40 mb-2 lg:bottom-auto lg:top-full lg:mb-0 lg:mt-2 w-40 rounded-lg border border-[var(--line)] bg-[var(--panel)] p-1 shadow-xl">
              <button
                type="button"
                onClick={() => openPanel("delete")}
                className="block w-full rounded px-3 py-2 text-left text-sm text-[var(--negative)]"
              >
                Eliminar
              </button>
            </div>
          </details>
        </div>
      ) : (
        <button
          type="button"
          className="button-primary button-create"
          onClick={() => openPanel("create")}
        >
          Crear categoría
        </button>
      )}

      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={() => {
          if (panel === "delete") menuTrigger.current?.focus();
          setPanel(null);
        }}
        onClick={closeDialogOnBackdropClick}
        className="fixed inset-0 m-auto max-h-[85dvh] w-[min(92vw,40rem)] overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4 text-[var(--ink)] shadow-2xl backdrop:bg-black/70 sm:p-8"
      >
        <div className="mb-6 flex items-start justify-between gap-4">
          <h2 id={titleId} className="text-xl font-medium">
            {panel === "create"
              ? "Crear categoría"
              : panel === "edit"
                ? "Editar categoría"
                : "Eliminar categoría"}
          </h2>
          <button
            type="button"
            aria-label="Cerrar ventana"
            onClick={() => dialog.current?.close()}
            className="rounded-md px-2 py-1 text-xl text-[var(--muted)]"
          >
            ×
          </button>
        </div>
        {panel === "create" && <CategoryForm />}
        {panel === "edit" && category && (
          <CategoryForm category={category} />
        )}
        {panel === "delete" && category && (
          <DeleteCategory id={category.id} />
        )}
      </dialog>
    </>
  );
}
