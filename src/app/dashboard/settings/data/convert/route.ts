import { auth } from "@clerk/nextjs/server";
import {
  convertFinanceFileToTemplateCsv,
  convertFinanceFileToWorkbook,
} from "@/features/data-portability/template-converter";
import { XLSX_CONTENT_TYPE } from "@/features/data-portability/workbook-builder";

export async function POST(request: Request): Promise<Response> {
  await auth.protect();

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return new Response("Enviá un archivo PDF, CSV, XLSX o XLS válido.", {
      status: 400,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0 || file.size > 2_000_000) {
    return new Response("Elegí un archivo PDF, CSV, XLSX o XLS de hasta 2 MB.", {
      status: 400,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const format = new URL(request.url).searchParams.get("format");

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());

    if (format === "csv") {
      const converted = await convertFinanceFileToTemplateCsv(file.name, bytes);
      return new Response(converted.csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${converted.filename}"`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    const converted = await convertFinanceFileToWorkbook(file.name, bytes);
    return new Response(Buffer.from(converted.workbook), {
      headers: {
        "Content-Type": XLSX_CONTENT_TYPE,
        "Content-Disposition": `attachment; filename="${converted.filename}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return new Response(
      error instanceof Error ? error.message : "No pudimos convertir el archivo a plantilla Excel.",
      {
        status: 400,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}
