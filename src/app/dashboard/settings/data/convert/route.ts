import { auth, currentUser } from "@clerk/nextjs/server";
import { convertFinanceFileToTemplateCsv } from "@/features/data-portability/template-converter";

export async function POST(request: Request): Promise<Response> {
  await auth.protect();

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return new Response("Enviá un archivo CSV, XLSX o XLS válido.", {
      status: 400,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0 || file.size > 2_000_000) {
    return new Response("Elegí un archivo CSV, XLSX o XLS de hasta 2 MB.", {
      status: 400,
      headers: { "Cache-Control": "no-store" },
    });
  }

  try {
    const user = await currentUser().catch(() => null);
    const clerkOwner = user?.fullName ?? [user?.firstName, user?.lastName].filter(Boolean).join(" ");
    const converted = await convertFinanceFileToTemplateCsv(
      file.name,
      new Uint8Array(await file.arrayBuffer()),
      clerkOwner,
    );

    return new Response(converted.csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${converted.filename}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return new Response(
      error instanceof Error ? error.message : "No pudimos convertir el archivo a plantilla CSV.",
      {
        status: 400,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}
