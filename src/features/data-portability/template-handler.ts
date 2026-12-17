import { auth } from "@clerk/nextjs/server";
import { createFinanceCsv } from "@/features/data-portability/data-portability-csv";
import {
  buildTemplateWorkbook,
  XLSX_CONTENT_TYPE,
} from "@/features/data-portability/workbook-builder";

export async function GET(request?: Request): Promise<Response> {
  await auth.protect();

  const format = request ? new URL(request.url).searchParams.get("format") : null;
  if (format === "csv") {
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

  const workbookBytes = buildTemplateWorkbook();
  return new Response(Buffer.from(workbookBytes), {
    headers: {
      "Content-Type": XLSX_CONTENT_TYPE,
      "Content-Disposition":
        'attachment; filename="obsidian-finances-plantilla.xlsx"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
