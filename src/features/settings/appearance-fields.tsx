"use client";

import { useState } from "react";
import { iconChoices, iconColors, iconColorLabels, iconLabels, iconChipBackground, type IconChoice } from "@/features/settings/appearance";
import { SettingsIcon } from "./settings-icon";

export function AppearanceFields({ initialIcon, initialColor }: { initialIcon: IconChoice; initialColor: string }) {
  const [icon, setIcon] = useState<IconChoice>(initialIcon);
  const [color, setColor] = useState(initialColor);

  return <>
    <fieldset>
      <legend className="text-xs text-[var(--muted)]">Icono</legend>
      <p className="mt-1 text-xs text-[var(--subtle)]">Deslizá hacia abajo para ver más opciones.</p>
      <div className="icon-strip mt-2 max-h-52 overflow-y-auto overscroll-y-contain p-1 pr-2 focus-visible:outline-2 focus-visible:outline-[var(--action)]" tabIndex={0} aria-label="Selector vertical de iconos">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(44px,1fr))] gap-2">
        {iconChoices.map(choice => <label key={choice} className={`flex min-h-12 cursor-pointer items-center justify-center rounded-md border focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--action)] ${icon === choice ? "border-[var(--action)] bg-[var(--accent-soft)] text-[var(--action)]" : "border-[var(--line)] hover:bg-[var(--raised)]"}`} title={iconLabels[choice]}>
          <input type="radio" name="icon" value={choice} checked={icon === choice} onChange={() => setIcon(choice)} className="sr-only" />
          <span className="sr-only">{iconLabels[choice]}</span>
          <SettingsIcon name={choice} className="size-5" />
        </label>)}
        </div>
      </div>
    </fieldset>
    <fieldset>
      <legend className="text-xs text-[var(--muted)]">Color del icono</legend>
      <div className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(44px,1fr))] justify-items-center gap-2">
        {iconColors.map(choice => <label key={choice} className={`flex size-11 cursor-pointer items-center justify-center rounded-full border-2 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--action)] ${color === choice ? "border-[var(--action)]" : "border-transparent hover:bg-[var(--raised)]"}`} title={iconColorLabels[choice]}>
          <input type="radio" name="icon_color" value={choice} checked={color === choice} onChange={() => setColor(choice)} className="sr-only" aria-label={`Color ${iconColorLabels[choice]}`} />
          <span className="size-7 rounded-full ring-1 ring-white/40" style={{ backgroundColor: choice }} />
        </label>)}
      </div>
    </fieldset>
    <p className="flex items-center gap-2 text-xs text-[var(--muted)]">Vista previa: <span className="inline-flex size-8 items-center justify-center rounded-md" style={{ color, backgroundColor: iconChipBackground(color) }}><SettingsIcon name={icon} className="size-6" /></span></p>
  </>;
}
