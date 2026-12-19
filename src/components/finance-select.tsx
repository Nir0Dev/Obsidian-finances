"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { PaymentLogo } from "@/features/accounts/payment-logo";
import { paymentProvider } from "@/features/accounts/payment-providers";
import { iconChipBackground, isIconChoice, isIconColor } from "@/features/settings/appearance";
import { categoryIcon, SettingsIcon } from "@/features/settings/settings-icon";

type AccountInfo = { id: string; name: string; kind?: string; currency?: string; currency_code?: string; icon?: string | null; icon_color?: string | null };
type CategoryInfo = { id: string; name: string; kind: string; icon?: string | null; icon_color?: string | null };
type Option = { value: string; label: string; account?: AccountInfo; category?: CategoryInfo };

export function accountOption(account: AccountInfo, withCurrency = true): Option {
  const currency = account.currency_code ?? account.currency;
  return { value: account.id, label: withCurrency && currency ? account.name + " · " + currency : account.name, account };
}

export function categoryOption(category: CategoryInfo): Option {
  return { value: category.id, label: category.name, category };
}

function OptionIcon({ option }: { option: Option }) {
  const { account, category } = option;
  if (account) {
    if (paymentProvider(account.name) || isIconChoice(account.icon) && isIconColor(account.icon_color)) {
      return <PaymentLogo name={account.name} icon={account.icon} iconColor={account.icon_color} size={23} className="shrink-0" />;
    }
    const icon = isIconChoice(account.icon) ? account.icon : account.kind === "credit" ? "credit-card" :
      account.kind === "bank" || account.kind === "cash" || account.kind === "wallet" || account.kind === "investment" ? account.kind : "other";
    return <span aria-hidden="true" className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-[var(--accent-soft)] text-[var(--action)]">
      <SettingsIcon name={icon} className="size-4" />
    </span>;
  }
  if (category) {
    const kind = category.kind === "income" ? "income" : "expense";
    const color = isIconColor(category.icon_color) ? category.icon_color : kind === "income" ? "#1baf7a" : "#eda100";
    return <span aria-hidden="true" className="inline-flex size-6 shrink-0 items-center justify-center rounded-md"
      style={{ color, backgroundColor: iconChipBackground(color) }}>
      <SettingsIcon name={categoryIcon({ kind, name: category.name, icon: isIconChoice(category.icon) ? category.icon : undefined })} className="size-4" />
    </span>;
  }
  return null;
}

export function FinanceSelect({ label, name, options, value, defaultValue = "", onChange, required = false, disabled = false, className = "", placeholder = "Elegí una opción", labelClassName = "text-xs text-[var(--muted)]" }: {
  label: string; name?: string; options: readonly Option[]; value?: string; defaultValue?: string;
  onChange?: (value: string) => void; required?: boolean; disabled?: boolean; className?: string; placeholder?: string; labelClassName?: string;
}) {
  const id = useId();
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const search = useRef({ text: "", at: 0 });
  const [selfValue, setSelfValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [invalid, setInvalid] = useState(false);
  const selected = options.find(option => option.value === (value ?? selfValue));
  const disabledNow = disabled || options.length === 0;
  const expanded = open && !disabledNow;
  const currentIndex = Math.min(index, options.length - 1);

  useEffect(() => {
    if (!expanded) return;
    const closeOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !container.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [expanded]);

  useEffect(() => {
    if (expanded && currentIndex >= 0) {
      const menu = list.current;
      const option = menu?.querySelector<HTMLElement>("[data-active=true]");
      if (menu && option) {
        const visible = menu.getBoundingClientRect(), bounds = option.getBoundingClientRect();
        if (bounds.top < visible.top) menu.scrollTop -= visible.top - bounds.top;
        else if (bounds.bottom > visible.bottom) menu.scrollTop += bounds.bottom - visible.bottom;
      }
    }
  }, [expanded, currentIndex]);

  function choose(option: Option) {
    setSelfValue(option.value);
    if (option.value || !required) setInvalid(false);
    setOpen(false);
    onChange?.(option.value);
    trigger.current?.focus();
  }

  function openList(last = false) {
    setIndex(selected ? options.indexOf(selected) : last ? options.length - 1 : 0);
    setOpen(true);
  }

  function handleKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "Tab") { setOpen(false); return; }
    if (event.key === "Escape" && expanded) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!expanded) openList(event.key === "ArrowUp");
      else setIndex(Math.max(0, Math.min(options.length - 1, currentIndex + (event.key === "ArrowDown" ? 1 : -1))));
      return;
    }
    if (expanded && (event.key === "Home" || event.key === "End")) {
      event.preventDefault();
      setIndex(event.key === "Home" ? 0 : options.length - 1);
      return;
    }
    if (expanded && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      if (options[currentIndex]) choose(options[currentIndex]);
      return;
    }
    if (event.key.length === 1 && event.key !== " " && !event.altKey && !event.ctrlKey && !event.metaKey) {
      const time = Date.now(), typed = (time - search.current.at < 550 ? search.current.text : "") + event.key.toLocaleLowerCase("es-AR");
      search.current = { text: typed, at: time };
      const match = options.findIndex(option => option.label.toLocaleLowerCase("es-AR").startsWith(typed));
      if (match >= 0) { event.preventDefault(); setIndex(match); setOpen(true); }
    }
  }

  return <div ref={container} className="min-w-0">
    <span id={id + "-label"} className={"block " + labelClassName}>{label}</span>
    {name && (
      <select name={name} className="sr-only" aria-hidden="true" tabIndex={-1} value={selected?.value ?? ""}
        required={required} disabled={disabled}
        onInvalid={event => { event.preventDefault(); setInvalid(true); trigger.current?.focus(); }}
        onChange={event => {
          const match = options.find(option => option.value === event.target.value);
          if (match) choose(match);
        }}>
        {!options.some(option => option.value === "") && <option value="">{placeholder}</option>}
        {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    )}
    <button ref={trigger} type="button" role="combobox" aria-haspopup="listbox" aria-expanded={expanded} aria-controls={id + "-options"}
      aria-labelledby={id + "-label " + id + "-value"} aria-required={required || undefined} aria-invalid={invalid || undefined}
      aria-activedescendant={expanded && currentIndex >= 0 ? id + "-opt-" + currentIndex : undefined} disabled={disabledNow}
      onBlur={event => { if (event.relatedTarget && !container.current?.contains(event.relatedTarget)) setOpen(false); }} onKeyDown={handleKey} onClick={() => expanded ? setOpen(false) : openList()}
      className={"mt-1 flex min-h-11 w-full items-center gap-2 rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-2 text-left text-sm text-[var(--ink)] disabled:opacity-60 " + className}>
      {selected && <OptionIcon option={selected} />}
      <span id={id + "-value"} className="min-w-0 flex-1 [overflow-wrap:anywhere]">{selected?.label ?? placeholder}</span>
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0 text-[var(--muted)]" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="m4 6 4 4 4-4" /></svg>
    </button>
    {invalid && !selected?.value && <p className="mt-1 text-xs text-[var(--negative)]" role="alert">Elegí una opción.</p>}
    <div hidden={!expanded} ref={list} role="listbox" id={id + "-options"} aria-labelledby={id + "-label"}
      className="mt-1 max-h-48 overflow-y-auto overscroll-contain rounded-lg border border-[var(--line)] bg-[var(--panel)] p-1">
      {expanded && options.map((option, i) => <div key={option.value} role="option" id={id + "-opt-" + i}
        aria-selected={selected?.value === option.value} data-active={i === currentIndex}
        onMouseDown={event => event.preventDefault()} onClick={() => choose(option)}
        className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm text-[var(--ink)] hover:bg-[var(--raised)] data-[active=true]:bg-[var(--raised)] aria-selected:text-[var(--action)]">
        <OptionIcon option={option} />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{option.label}</span>
      </div>)}
    </div>
  </div>;
}
