"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

export function RetryLoad() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => startTransition(() => router.refresh())}
      className="button-secondary mt-4"
    >
      {pending ? "Reintentando…" : "Reintentar"}
    </button>
  );
}
