"use client";

import Link from "next/link";
import { useAuth } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { bindInboxRefresh } from "./inbox-refresh";
import { useCallback, useEffect, useRef, useState } from "react";
import { Surface } from "@/components/surface";

type Kind = "fixed_expense" | "statement";
type Notice = { id: string; occurrence_key: string; kind: Kind; due_date: string; title: string; read_at: string | null };
export type LiveDeadline = { key: string; title: string; due: string; kind: Kind };

export function AlertInbox({ owner, today, tomorrow, live, enabled }: {
  owner: string; today: string; tomorrow: string; live: LiveDeadline[]; enabled: boolean;
}) {
  const { userId } = useAuth();
  const router = useRouter();
  const active = userId === owner;
  const [items, setItems] = useState<Notice[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  const pageCount = useRef(1);
  const locallyRead = useRef(new Set<string>());

  const refresh = useCallback(async (after?: string) => {
    if (!enabled || !active || (request.current && !after)) return;
    request.current?.abort();
    const task = new AbortController();
    request.current = task;
    setBusy(true);
    try {
      const notices: Notice[] = [];
      let cursor: string | null = after ?? null;
      const pages = after ? 1 : pageCount.current;
      let loaded = 0;
      do {
        const url = cursor ? "/api/alerts/inbox?after=" + encodeURIComponent(cursor) : "/api/alerts/inbox";
        const response = await fetch(url, { signal: task.signal, cache: "no-store" });
        if (!response.ok) throw new Error("inbox");
        const data = await response.json() as { owner: string; items: Notice[]; next: string | null };
        if (task.signal.aborted || request.current !== task || data.owner !== owner) return;
        notices.push(...data.items);
        cursor = data.next;
        loaded++;
      } while (cursor && loaded < pages);
      setItems(current => {
        const unique = new Map((after ? current : []).map(item => [item.occurrence_key, item]));
        for (const item of notices) unique.set(item.occurrence_key, locallyRead.current.has(item.id)
          ? { ...item, read_at: item.read_at ?? "read" } : item);
        return [...unique.values()];
      });
      pageCount.current = after ? pageCount.current + 1 : loaded;
      setNext(cursor);
      setError("");
    } catch {
      if (!task.signal.aborted) setError("No pudimos actualizar los avisos. Intentá de nuevo cuando tengas conexión.");
    } finally {
      if (request.current === task) {
        request.current = null;
        setBusy(false);
      }
    }
  }, [active, enabled, owner]);

  useEffect(() => {
    if (!active) return;
    const unbind = bindInboxRefresh(window, document, (reconnected) => {
      if (reconnected) {
        request.current?.abort();
        request.current = null;
        router.refresh();
      }
      void refresh();
    });
    return () => {
      request.current?.abort();
      request.current = null;
      unbind();
    };
  }, [active, refresh, router]);

  async function markRead(id: string) {
    setReading(id);
    try {
      const response = await fetch("/api/alerts/inbox", { method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
      if (!response.ok) throw new Error("read");
      locallyRead.current.add(id);
      setItems(current => current.map(item => item.id === id ? { ...item, read_at: "read" } : item));
      setError("");
    } catch {
      setError("No se marcó como leído. Volvé a intentar cuando tengas conexión.");
    } finally {
      setReading(null);
    }
  }

  if (!active) return null;
  const rows = new Map<string, LiveDeadline & { notice?: Notice }>(live.map(entry => [entry.key, entry]));
  for (const item of items) {
    const existing = rows.get(item.occurrence_key);
    rows.set(item.occurrence_key, {
      key: item.occurrence_key, title: existing?.title ?? item.title, due: item.due_date,
      kind: item.kind, notice: item,
    });
  }
  if (!rows.size && !error && !next) return null;
  const href = (kind: Kind) => kind === "statement" ? "/dashboard/accounts/cards" : "/dashboard/fixed-expenses";
  const ordered = [...rows.values()].sort((a, b) => a.due.localeCompare(b.due) || a.key.localeCompare(b.key));
  return (
    <Surface className="mb-5 grid gap-3 p-5 sm:p-6">
      <h2 className="text-lg">Vencimientos</h2>
      <ul className="divide-y divide-[var(--line)]">
        {ordered.map(row => (
          <li key={row.key} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <div>
              <Link href={href(row.kind)} className="font-medium [overflow-wrap:anywhere]">{row.title}</Link>
              <p className="text-sm text-[var(--muted)]">{row.due === tomorrow ? "Vence mañana" :
                row.due === today ? "Vence hoy" : row.due < today ? "Venció el " + row.due.split("-").reverse().join("/") :
                "Vence el " + row.due.split("-").reverse().join("/")}</p>
            </div>
            {row.notice?.read_at ? <span className="text-sm text-[var(--muted)]">Leído</span> :
              row.notice && <button type="button" className="button-secondary" disabled={reading !== null}
                onClick={() => void markRead(row.notice!.id)}>Marcar leído</button>}
          </li>
        ))}
      </ul>
      {error && <p role="status" className="text-sm text-[var(--muted)]">{error}</p>}
      {error && <button type="button" className="button-secondary justify-self-start" disabled={busy}
        onClick={() => void refresh()}>Reintentar</button>}
      {next && <button type="button" className="button-secondary justify-self-start" disabled={busy}
        onClick={() => void refresh(next)}>Ver más avisos</button>}
    </Surface>
  );
}
