"use client";

import { useId, useState } from "react";
import type { Category } from "@/features/categories/categories";
import { iconChipBackground } from "@/features/settings/appearance";
import { categoryIcon, SettingsIcon } from "@/features/settings/settings-icon";

const control = "mt-2 w-full rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-2.5 text-sm text-white outline-none transition focus:border-white/40";

function categoryColor(category: Category): string {
  return category.icon_color ?? (category.kind === "income" ? "#1baf7a" : "#eda100");
}

function CategoryChip({ category, size }: { category: Category; size: number }) {
  const color = categoryColor(category);
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded"
      style={{ width: size, height: size, color, backgroundColor: iconChipBackground(color) }}
    >
      <SettingsIcon name={categoryIcon(category)} className="size-[70%]" />
    </span>
  );
}

export function CategoryPicker({
  categories,
  value,
  onChange,
}: {
  categories: readonly Category[];
  value: string;
  onChange: (categoryId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const labelId = useId();
  const panelId = useId();
  const selected = categories.find(category => category.id === value) ?? categories[0];

  return (
    <div>
      <span id={labelId} className="text-xs text-[var(--muted)]">Categoría</span>
      <input type="hidden" name="category_id" value={selected?.id ?? ""} />
      <button
        type="button"
        aria-labelledby={labelId}
        aria-expanded={open}
        aria-controls={panelId}
        disabled={categories.length === 0}
        onClick={() => setOpen(current => !current)}
        className={`${control} flex items-center gap-2 text-left disabled:opacity-60`}
      >
        {selected && <CategoryChip category={selected} size={24} />}
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          {selected?.name ?? "Sin categorías"}
        </span>
        <span aria-hidden="true" className="shrink-0 text-[var(--muted)]">▾</span>
      </button>

      {open && categories.length > 0 && (
        <div
          id={panelId}
          role="group"
          aria-label="Categorías"
          className="mt-2 max-h-64 overflow-y-auto overscroll-y-contain rounded-md border border-[var(--line)] bg-[var(--canvas)] p-1"
        >
          {categories.map(category => {
            const active = category.id === selected?.id;
            return (
              <button
                key={category.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  onChange(category.id);
                  setOpen(false);
                }}
                className={`flex min-h-11 w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-[var(--raised)] ${active ? "bg-[var(--accent-soft)] text-[var(--action)]" : "text-[var(--ink)]"}`}
              >
                <CategoryChip category={category} size={26} />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{category.name}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
