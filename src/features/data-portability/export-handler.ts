import { auth } from "@clerk/nextjs/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createFinanceCsv } from "@/features/data-portability/data-portability-csv";
import {
  buildFinanceWorkbook,
  XLSX_CONTENT_TYPE,
} from "@/features/data-portability/workbook-builder";
import { encodeCardCell, normalizeImportCard, type ImportCard } from "@/features/data-portability/import-card";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { parseAccountId } from "@/features/accounts/accounts";

type AccountRow = {
  id: string;
  name: string;
  kind: string;
  currency_code: string;
  opening_balance: string;
};

type CardRow = {
  account_id: string;
  bank: string;
  network: string;
  last_four: string | null;
  credit_limit: string | null;
  closing_day: number | null;
  due_day: number | null;
  tracking_from: string;
};

type CategoryRow = {
  id: string;
  name: string;
  kind: "income" | "expense";
  icon: string | null;
  icon_color: string | null;
};

type MovementRow = {
  id: string;
  kind: "income" | "expense" | "transfer";
  account_id: string | null;
  transfer_account_id: string | null;
  category_id: string | null;
  currency_code: string;
  amount: string;
  note: string | null;
  occurred_at: string;
};

const PAGE_SIZE = 500;

async function readAll<T>(
  query: (
    from: number,
    to: number,
  ) => PromiseLike<{
    data: unknown;
    error: { code: string } | null;
  }>,
): Promise<T[]> {
  const rows: T[] = [];

  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await query(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(`Supabase: ${error.code}`);

    const page = (data ?? []) as T[];
    rows.push(...page);

    if (page.length < PAGE_SIZE) return rows;
  }
}

async function readOwnData(client: SupabaseClient, userId: string, accountId: string | null) {
  const [accounts, categories, movements, cards] = await Promise.all([
    readAll<AccountRow>((from, to) =>
      client
        .from("accounts")
        .select("id,name,kind,currency_code,opening_balance::text")
        .eq("user_id", userId)
        .order("id")
        .range(from, to),
    ),
    readAll<CategoryRow>((from, to) =>
      client
        .from("categories")
        .select("id,name,kind,icon,icon_color")
        .eq("user_id", userId)
        .order("id")
        .range(from, to),
    ),
    readAll<MovementRow>((from, to) => {
      let query = client
        .from("transactions")
        .select(
          "id,kind,account_id,transfer_account_id,category_id,currency_code,amount::text,note,occurred_at",
        )
        .eq("user_id", userId);
      if (accountId) query = query.or(`account_id.eq.${accountId},transfer_account_id.eq.${accountId}`);
      return query.order("occurred_at")
        .order("id")
        .range(from, to);
    }),
    readAll<CardRow>((from, to) =>
      client
        .from("credit_card_configs")
        .select("account_id,bank,network,last_four,credit_limit::text,closing_day,due_day,tracking_from")
        .eq("user_id", userId)
        .order("account_id")
        .range(from, to),
    ),
  ]);

  return { accounts, categories, movements, cards };
}

export async function GET(request: Request): Promise<Response> {
  const { userId } = await auth.protect();
  const params = new URL(request.url).searchParams;
  const rawAccount = params.get("account");
  const onlyMovements = params.get("solo") === "movimientos";
  const format = params.get("format") === "csv" ? "csv" : "xlsx";
  const accountId = rawAccount ? parseAccountId(rawAccount) : null;
  if (rawAccount && !accountId) return new Response("Cuenta inválida.", { status: 400, headers: { "Cache-Control": "no-store" } });

  try {
    const { accounts, categories, movements, cards } = await readOwnData(
      createServerSupabaseClient(),
      userId,
      accountId,
    );
    if (accountId && !accounts.some(account => account.id === accountId)) {
      return new Response("Cuenta no disponible.", { status: 404, headers: { "Cache-Control": "no-store" } });
    }

    const accountsById = new Map(accounts.map((account) => [account.id, account]));
    const cardsById = new Map<string, ImportCard>(
      cards.map(card => [card.account_id, normalizeImportCard(card, accountsById.get(card.account_id)?.name ?? "")]),
    );
    const categoriesById = new Map(categories.map((category) => [category.id, category]));
    const dateInBuenosAires = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "America/Argentina/Buenos_Aires",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });

    const referencedAccounts = new Set(movements.flatMap(movement => [movement.account_id, movement.transfer_account_id]));
    const referencedCategories = new Set(movements.map(movement => movement.category_id).filter(Boolean));
    const filteredAccounts = onlyMovements
      ? []
      : accounts.filter(account => !accountId || account.id === accountId || referencedAccounts.has(account.id));
    const filteredCategories = onlyMovements
      ? []
      : categories.filter(category => !accountId || referencedCategories.has(category.id));

    for (const movement of movements) {
      const source = accountsById.get(movement.account_id ?? "");
      const destination = movement.transfer_account_id
        ? accountsById.get(movement.transfer_account_id)
        : undefined;
      const category = movement.category_id
        ? categoriesById.get(movement.category_id)
        : undefined;

      if (
        (movement.account_id && !source) ||
        (movement.transfer_account_id && !destination) ||
        (movement.category_id && !category)
      ) {
        throw new Error("Referencia financiera incompleta");
      }
    }

    const prefix = onlyMovements ? "obsidian-finances-movimientos" : "obsidian-finances-extracto";
    const dateSuffix = new Date().toISOString().slice(0, 10);

    if (format === "xlsx") {
      const workbookBytes = buildFinanceWorkbook({
        categories: filteredCategories.map(category => ({
          name: category.name,
          kind: category.kind,
          icon: category.icon,
          icon_color: category.icon_color,
        })),
        accounts: filteredAccounts.map(account => ({
          name: account.name,
          kind: account.kind,
          currency_code: account.currency_code,
          opening_balance: account.opening_balance,
          card: cardsById.get(account.id),
        })),
        movements: movements.map(movement => {
          const source = accountsById.get(movement.account_id ?? "");
          const category = movement.category_id ? categoriesById.get(movement.category_id) : undefined;
          return {
            date: dateInBuenosAires.format(new Date(movement.occurred_at)),
            kind: movement.kind,
            category: category?.name ?? "",
            amount: movement.amount,
            currency: movement.currency_code,
            account: source?.name ?? "",
            description: movement.note ?? "",
          };
        }),
      });

      const filename = `${prefix}-${dateSuffix}.xlsx`;
      return new Response(Buffer.from(workbookBytes), {
        headers: {
          "Content-Type": XLSX_CONTENT_TYPE,
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    const rows: string[][] = filteredAccounts.map((account) => [
      "cuenta",
      "",
      "",
      account.id,
      account.name,
      account.kind,
      "",
      "",
      "",
      "",
      account.currency_code,
      "",
      account.opening_balance,
      encodeCardCell(cardsById.get(account.id)),
    ]);

    for (const movement of movements) {
      const source = accountsById.get(movement.account_id ?? "");
      const destination = movement.transfer_account_id
        ? accountsById.get(movement.transfer_account_id)
        : undefined;
      const category = movement.category_id
        ? categoriesById.get(movement.category_id)
        : undefined;

      rows.push([
        "movimiento",
        dateInBuenosAires.format(new Date(movement.occurred_at)),
        movement.kind,
        source?.id ?? "",
        source?.name ?? "",
        source?.kind ?? "",
        destination?.id ?? "",
        destination?.name ?? "",
        category?.id ?? "",
        category?.name ?? "",
        movement.currency_code,
        movement.amount,
        "",
        movement.note ?? "",
      ]);
    }

    const filename = `${prefix}-${dateSuffix}.csv`;

    return new Response(createFinanceCsv(rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response("No pudimos preparar el extracto.", {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
