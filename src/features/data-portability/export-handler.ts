import { auth } from "@clerk/nextjs/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createFinanceCsv } from "@/features/data-portability/data-portability-csv";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { parseAccountId } from "@/features/accounts/accounts";

type AccountRow = {
  id: string;
  name: string;
  kind: string;
  currency_code: string;
  opening_balance: string;
};

type CategoryRow = {
  id: string;
  name: string;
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
  const [accounts, categories, movements] = await Promise.all([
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
        .select("id,name")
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
  ]);

  return { accounts, categories, movements };
}

export async function GET(request: Request): Promise<Response> {
  const { userId } = await auth.protect();
  const params = new URL(request.url).searchParams;
  const rawAccount = params.get("account");
  const onlyMovements = params.get("solo") === "movimientos";
  const accountId = rawAccount ? parseAccountId(rawAccount) : null;
  if (rawAccount && !accountId) return new Response("Cuenta inválida.", { status: 400, headers: { "Cache-Control": "no-store" } });

  try {
    const { accounts, categories, movements } = await readOwnData(
      createServerSupabaseClient(),
      userId,
      accountId,
    );
    if (accountId && !accounts.some(account => account.id === accountId)) return new Response("Cuenta no disponible.", { status: 404, headers: { "Cache-Control": "no-store" } });

    const accountsById = new Map(accounts.map((account) => [account.id, account]));
    const categoriesById = new Map(
      categories.map((category) => [category.id, category]),
    );
    const dateInBuenosAires = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "America/Argentina/Buenos_Aires",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });

    // Include counterpart metadata for transfers; never turn a transfer into two movements.
    const referenced = new Set(movements.flatMap(movement => [movement.account_id, movement.transfer_account_id]));
    const rows: string[][] = onlyMovements
      ? []
      : accounts.filter(account => !accountId || account.id === accountId || referenced.has(account.id)).map((account) => [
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
      "",
    ]);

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

    const prefix = onlyMovements ? "obsidian-finances-movimientos" : "obsidian-finances-extracto";
    const filename = `${prefix}-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;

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
