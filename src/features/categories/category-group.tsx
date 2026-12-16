import { Surface } from "@/components/surface";
import type { Category, CategoryKind } from "@/features/categories/categories";
import { CategoryActions } from "./category-actions";

export function CategoryGroup({ title, kind, categories }: {
  title: string;
  kind: CategoryKind;
  categories: Category[];
}) {
  const items = categories.filter(category => category.kind === kind);

  return (
    <section aria-label={title} className="min-w-0">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-medium text-[var(--ink)]">{title}</h3>
        <span className="text-xs tabular-nums text-[var(--subtle)]">{items.length}</span>
      </div>
      {items.length === 0 ? (
        <Surface className="p-4">
          <p className="text-sm text-[var(--muted)]">Todavía no tenés categorías de {title.toLowerCase()}.</p>
        </Surface>
      ) : (
        <Surface>
          <ul role="list" className="divide-y divide-[var(--line)]">
            {items.map(category => (
              <li key={category.id}><CategoryActions category={category} /></li>
            ))}
          </ul>
        </Surface>
      )}
    </section>
  );
}
