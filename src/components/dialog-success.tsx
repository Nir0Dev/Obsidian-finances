"use client";

import { useEffect, useRef } from "react";

export function DialogSuccess({ state }: { state: { status: string } }) {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (state.status === "success") marker.current?.closest("dialog")?.close();
  }, [state]);
  return <span hidden ref={marker} />;
}
