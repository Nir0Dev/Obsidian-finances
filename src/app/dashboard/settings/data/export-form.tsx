"use client";

import { useState, type FormEvent, type ReactNode } from "react";

type SavePicker = (options: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
}) => Promise<FileSystemFileHandle>;

const endpoint = "/dashboard/settings/data/export";

export function ExportForm({ children }: { children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    const browser = window as Window & { showSaveFilePicker?: SavePicker };
    if (!browser.showSaveFilePicker) return;
    event.preventDefault();
    const account = String(new FormData(event.currentTarget).get("account") ?? "");
    const url = endpoint + "?" + new URLSearchParams({ account });
    setBusy(true);
    setError("");
    try {
      const handle = await browser.showSaveFilePicker({
        suggestedName: `obsidian-finances-extracto-${new Date().toISOString().slice(0, 10)}.csv`,
        types: [{ description: "Extracto CSV", accept: { "text/csv": [".csv"] } }],
      });
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok || !response.headers.get("content-type")?.startsWith("text/csv")) {
        throw new Error("export");
      }
      const contents = await response.blob();
      const stream = await handle.createWritable();
      await stream.write(contents);
      await stream.close();
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "SecurityError") {
        window.location.assign(url);
      } else if (!(cause instanceof DOMException && cause.name === "AbortError")) {
        setError("No se pudo guardar el extracto. Intentá nuevamente.");
      }
    } finally {
      setBusy(false);
    }
  }

  return <form action={endpoint} method="get" onSubmit={save} className="flex flex-wrap items-center gap-3">
    {children}
    <button type="submit" className="button-secondary" disabled={busy}>{busy ? "Guardando…" : "Exportar extracto CSV"}</button>
    {error && <p role="alert">{error}</p>}
  </form>;
}
