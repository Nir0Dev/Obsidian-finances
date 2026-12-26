"use client";

import { useLayoutEffect, useRef } from "react";

type AssistantComposerProps = {
  value: string;
  onChange: (next: string) => void;
  onSubmit: () => void;
  disabled: boolean;
  isPending: boolean;
  compact?: boolean;
  inputRef?: React.RefObject<HTMLTextAreaElement | null>;
  transcriptNotice?: string | null;
  voiceControl?: React.ReactNode;
};

export function AssistantComposer({
  value,
  onChange,
  onSubmit,
  disabled,
  isPending,
  compact = false,
  inputRef,
  transcriptNotice,
  voiceControl,
}: AssistantComposerProps) {
  const internalRef = useRef<HTMLTextAreaElement>(null);
  const textareaRef = inputRef ?? internalRef;

  // Fit the field to its text, also when its width changes (rotation, quick box -> panel).
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const fit = () => {
      el.style.height = "";
      if (!el.value) return;
      const borders = el.offsetHeight - el.clientHeight;
      el.style.height = `${el.scrollHeight + borders}px`;
    };
    fit();
    let width = el.offsetWidth;
    const observer = new ResizeObserver(() => {
      if (el.offsetWidth === width) return;
      width = el.offsetWidth;
      fit();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [value, textareaRef]);

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!disabled && value.trim()) {
        onSubmit();
      }
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!disabled && value.trim()) onSubmit();
      }}
      className={compact ? "border-t border-[var(--line)] bg-[var(--panel)] px-3 py-2" : "border-t border-[var(--line)] bg-[var(--panel)] px-3 py-3 sm:px-4"}
    >
      {transcriptNotice && (
        <p role="status" className="mb-1.5 text-xs font-medium text-[var(--info)]">
          {transcriptNotice}
        </p>
      )}
      <div className="flex items-end gap-2">
        <label htmlFor="assistant-input" className="sr-only">
          Mensaje para el asistente
        </label>
        <textarea
          ref={textareaRef}
          id="assistant-input"
          rows={1}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Escribí o dictá un gasto…"
          disabled={disabled}
          maxLength={1000}
          className="assistant-scroll h-11 min-h-11 max-h-[200px] flex-1 resize-none placeholder:overflow-hidden placeholder:text-ellipsis placeholder:whitespace-nowrap rounded-xl border border-[var(--line)] bg-[var(--canvas)] px-3 py-2.5 text-sm leading-relaxed text-[var(--ink)] placeholder:text-[var(--subtle)] focus:border-[var(--action)] focus:outline-none sm:px-3.5"
        />
        {voiceControl}
        <button
          type="submit"
          disabled={disabled || !value.trim()}
          aria-label={isPending ? "Enviando mensaje" : "Enviar mensaje"}
          className={
            compact
              ? "button-primary !h-11 !min-h-11 !w-11 !min-w-11 shrink-0 !p-0"
              : "button-primary !h-11 !min-h-11 !w-11 !min-w-11 shrink-0 !p-0 sm:!w-auto sm:!px-4 sm:!py-2.5"
          }
        >
          <svg
            aria-hidden="true"
            data-assistant-send-icon="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={compact ? "h-5 w-5" : "h-5 w-5 sm:hidden"}
          >
            <path d="M5 12h14" />
            <path d="m12 5 7 7-7 7" />
          </svg>
          {!compact && <span className="hidden sm:inline">{isPending ? "Enviando…" : "Enviar"}</span>}
        </button>
      </div>
    </form>
  );
}
