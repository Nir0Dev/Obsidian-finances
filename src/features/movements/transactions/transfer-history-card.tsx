import type { Account } from "@/features/accounts/accounts";
import type { Category } from "@/features/categories/categories";
import { decimalToCents, formatMoney } from "@/lib/money";
import { MovementCard } from "./movement-card";
import type { HistoryItem } from "./movement-history";

export function TransferHistoryCard({ item, accounts, categories }: {
  item: Extract<HistoryItem, { type: "transfer" }>;
  accounts: Account[];
  categories: Category[];
}) {
  const from = item.rows.find(row => row.kind === "expense" || row.kind === "transfer");
  const to = item.rows.find(row => row.kind === "income");
  const name = (id: string | null | undefined) => accounts.find(account => account.id === id)?.name;
  const origin = name(from?.account_id);
  const destination = name(to?.account_id ?? from?.transfer_account_id);
  const description = origin && destination ? origin + " → " + destination : item.rows[0].note || origin || destination;
  const amounts = item.rows.map(row => formatMoney(decimalToCents(row.amount), row.currency_code));
  const editable = item.cardLabel ? [] : item.rows.flatMap(row => row.kind !== "transfer" && row.category_id
    ? [{ ...row, kind: row.kind, category_id: row.category_id }] : []);
  return (
    <li className="min-w-0 px-4 py-3 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <p className="text-sm font-medium text-[var(--ink)]">{item.cardLabel ?? "Traspaso"}</p>
          {description && <p className="mt-1 text-xs text-[var(--muted)]">{description}</p>}
        </div>
        <p className="text-sm font-medium tabular-nums text-[var(--info)] [overflow-wrap:anywhere]">
          {amounts.length === 2 && amounts[0] !== amounts[1] ? amounts.join(" → ") : amounts[0]}
        </p>
      </div>
      {editable.length > 0 && <details className="mt-2">
        <summary className="min-h-8 cursor-pointer text-xs text-[var(--action)]">Ver movimientos del traspaso</summary>
        <ul className="divide-y divide-[var(--line)] border-t border-[var(--line)]">
          {editable.map(row => <MovementCard key={row.id} item={{ type: "transaction", data: row }} accounts={accounts} categories={categories} />)}
        </ul>
      </details>}
    </li>
  );
}
