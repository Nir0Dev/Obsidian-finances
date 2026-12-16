import { auth } from "@clerk/nextjs/server";
import { createFinanceCsv } from "@/features/data-portability/data-portability-csv";

export async function GET(): Promise<Response> {
  await auth.protect();

  return new Response(createFinanceCsv([
    ["movimiento", "2026-01-15", "expense", "", "Cuenta de ejemplo", "", "", "", "", "Categoría de ejemplo", "ARS", "1500.00", "", "EJEMPLO FICTICIO: reemplazar por datos propios"],
  ]), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition":
        'attachment; filename="obsidian-finances-plantilla.csv"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
