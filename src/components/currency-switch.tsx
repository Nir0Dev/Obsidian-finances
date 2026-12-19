import Link from "next/link";
import "./currency-switch.css";

type Unit = "ARS" | "USD";
type Props = { value: Unit; label: string; className?: string } & (
  | { hrefs: Record<Unit, string>; onChange?: never }
  | { hrefs?: never; onChange: (unit: Unit) => void }
);

export function CurrencySwitch({ value, label, className = "", hrefs, onChange }: Props) {
  const Group = hrefs ? "nav" : "div";
  return (
    <Group className={`currency-switch ${className}`} aria-label={label}
      role={hrefs ? undefined : "group"} data-currency={value}>
      {(["ARS", "USD"] as const).map(unit => hrefs ? (
        <Link key={unit} href={hrefs[unit]} scroll={false}
          aria-current={value === unit ? "true" : undefined}>{unit}</Link>
      ) : (
        <button key={unit} type="button" aria-pressed={value === unit}
          onClick={() => onChange(unit)}>{unit}</button>
      ))}
    </Group>
  );
}
