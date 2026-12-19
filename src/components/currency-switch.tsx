"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useOptimistic } from "react";
import "./currency-switch.css";

type Unit = "ARS" | "USD";
type Props = { value: Unit; label: string; className?: string } & (
  | { hrefs: Record<Unit, string>; onChange?: never }
  | { hrefs?: never; onChange: (unit: Unit) => void }
);

export function CurrencySwitch({ value, label, className = "", hrefs, onChange }: Props) {
  const router = useRouter();
  const [visualValue, selectOptimistically] = useOptimistic(value);
  const Group = hrefs ? "nav" : "div";
  return (
    <Group className={`currency-switch ${className}`} aria-label={label}
      role={hrefs ? undefined : "group"} data-currency={visualValue}>
      {(["ARS", "USD"] as const).map(unit => hrefs ? (
        <Link key={unit} href={hrefs[unit]} scroll={false} onNavigate={event => {
          event.preventDefault();
          startTransition(() => {
            selectOptimistically(unit);
            router.push(hrefs[unit], { scroll: false });
          });
        }}
          aria-current={visualValue === unit ? "true" : undefined}>{unit}</Link>
      ) : (
        <button key={unit} type="button" aria-pressed={value === unit}
          onClick={() => onChange(unit)}>{unit}</button>
      ))}
    </Group>
  );
}
