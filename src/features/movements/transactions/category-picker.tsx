"use client";

import type { Category } from "@/features/categories/categories";
import { categoryOption, FinanceSelect } from "@/components/finance-select";

export function CategoryPicker({ categories, value, onChange }: {
  categories: readonly Category[]; value: string; onChange: (categoryId: string) => void;
}) {
  const selected = categories.find(category => category.id === value) ?? categories[0];
  return <FinanceSelect label="Categoría" name="category_id" options={categories.map(categoryOption)}
    value={selected?.id ?? ""} onChange={onChange} placeholder="Sin categorías" disabled={categories.length === 0} />;
}
