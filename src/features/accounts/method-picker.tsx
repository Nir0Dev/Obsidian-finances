"use client";

import { useId, useState } from "react";
import type { Account, AccountKind } from "@/features/accounts/accounts";
import { paymentProvider, paymentProviders } from "@/features/accounts/payment-providers";
import type { AccountMethod } from "@/features/settings/account-methods";
import type { AccountTemplate } from "@/features/settings/account-templates";
import { iconChipBackground, isIconChoice, isIconColor, type IconChoice } from "@/features/settings/appearance";
import { SettingsIcon } from "@/features/settings/settings-icon";
import { PaymentLogo } from "./payment-logo";

export type MethodOption = {
  key: string;
  label: string;
  kind: AccountKind;
  icon: IconChoice | null;
  iconColor: string | null;
  logo: string | null;
  group: "template" | "custom" | "credit" | "provider";
};

const control = "mt-2 w-full rounded-md border border-[var(--line)] bg-[var(--canvas)] px-3 py-2.5 text-sm text-white outline-none transition focus:border-white/40";

const creditOptions: MethodOption[] = [
  { key: "kind:credit", label: "Crédito", kind: "credit", icon: "credit-card", iconColor: "#d55181", logo: null, group: "credit" },
  { key: "kind:investment", label: "Inversión", kind: "investment", icon: "trending-up", iconColor: "#1baf7a", logo: null, group: "credit" },
];

export function buildMethodOptions(
  templates: readonly AccountTemplate[],
  methods: readonly AccountMethod[],
  accountKind?: AccountKind,
): MethodOption[] {
  const options: MethodOption[] = templates.map(template => ({
    key: `template:${template.kind}`,
    label: template.label,
    kind: template.kind,
    icon: template.icon,
    iconColor: template.iconColor,
    logo: null,
    group: "template",
  }));

  for (const method of methods) {
    options.push({
      key: `custom:${method.id}`,
      label: method.name,
      kind: method.kind,
      icon: method.icon,
      iconColor: method.icon_color,
      logo: null,
      group: "custom",
    });
  }

  for (const option of creditOptions) {
    if (option.kind === accountKind) options.push(option);
  }

  for (const provider of paymentProviders) {
    options.push({
      key: `provider:${provider.logo}`,
      label: provider.name,
      kind: provider.kind,
      icon: null,
      iconColor: null,
      logo: provider.logo,
      group: "provider",
    });
  }

  return options;
}

export function initialSelection(account: Account | undefined, options: MethodOption[]): string {
  const templateKey = (kind: AccountKind) =>
    options.some(option => option.key === `template:${kind}`) ? `template:${kind}` : `kind:${kind}`;

  if (!account) return "template:cash";
  if (isIconChoice(account.icon) && isIconColor(account.icon_color)) {
    const custom = options.find(option =>
      option.group === "custom" && option.label === account.name && option.kind === account.kind,
    );
    return custom?.key ?? templateKey(account.kind);
  }
  const provider = options.find(option =>
    option.group === "provider" && paymentProvider(account.name)?.logo === option.logo,
  );
  return provider?.key ?? templateKey(account.kind);
}

function MethodIcon({ option, size }: { option: MethodOption; size: number }) {
  if (option.logo) return <PaymentLogo name={option.label} size={size} className="" />;
  if (option.icon && option.iconColor) {
    return (
      <span
        aria-hidden="true"
        className="inline-flex shrink-0 items-center justify-center rounded"
        style={{ width: size, height: size, color: option.iconColor, backgroundColor: iconChipBackground(option.iconColor) }}
      >
        <SettingsIcon name={option.icon} className="size-[70%]" />
      </span>
    );
  }
  return null;
}

export function MethodPicker({
  options,
  value,
  onChange,
  onCreate,
}: {
  options: MethodOption[];
  value: string;
  onChange: (key: string) => void;
  onCreate: () => void;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const selected = options.find(option => option.key === value) ?? options[0];
  const visible = options.filter(option => option.group !== "provider");
  const providers = options.filter(option => option.group === "provider");

  return (
    <div>
      <span className="text-xs text-[var(--muted)]">Tipo</span>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(current => !current)}
        className={`${control} flex items-center gap-2 text-left`}
      >
        {selected && <MethodIcon option={selected} size={24} />}
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{selected?.label ?? "Elegí un tipo"}</span>
        <span aria-hidden="true" className="shrink-0 text-[var(--muted)]">▾</span>
      </button>

      {open && (
        <div
          id={panelId}
          role="group"
          aria-label="Tipos de cuenta"
          className="mt-2 max-h-64 overflow-y-auto overscroll-y-contain rounded-md border border-[var(--line)] bg-[var(--canvas)] p-1"
        >
          <p className="px-2 pb-1 pt-2 text-xs text-[var(--subtle)]">Tus métodos</p>
          {visible.map(option => (
            <button
              key={option.key}
              type="button"
              aria-pressed={option.key === value}
              onClick={() => {
                onChange(option.key);
                setOpen(false);
              }}
              className={`flex min-h-11 w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-[var(--raised)] ${option.key === value ? "bg-[var(--accent-soft)] text-[var(--action)]" : "text-[var(--ink)]"}`}
            >
              <MethodIcon option={option} size={26} />
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{option.label}</span>
            </button>
          ))}
          {providers.length > 0 && (
            <div className="mt-1 border-t border-[var(--line)] pt-1">
              <p className="px-2 pb-1 pt-2 text-xs text-[var(--subtle)]">Bancos y billeteras</p>
              {providers.map(option => (
                <button
                  key={option.key}
                  type="button"
                  aria-pressed={option.key === value}
                  onClick={() => {
                    onChange(option.key);
                    setOpen(false);
                  }}
                  className={`flex min-h-11 w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-[var(--raised)] ${option.key === value ? "bg-[var(--accent-soft)] text-[var(--action)]" : "text-[var(--ink)]"}`}
                >
                  <MethodIcon option={option} size={26} />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{option.label}</span>
                </button>
              ))}
            </div>
          )}
          <div className="mt-1 border-t border-[var(--line)] pt-1">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onCreate();
              }}
              className="flex min-h-11 w-full items-center gap-2 rounded px-2 text-left text-sm text-[var(--action)] hover:bg-[var(--raised)]"
            >
              <SettingsIcon name="circle-plus" className="size-5" />
              Crear otro método de pago
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
