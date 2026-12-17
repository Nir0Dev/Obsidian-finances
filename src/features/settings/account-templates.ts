import type { AccountKind } from "../accounts/accounts";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isIconChoice, isIconColor, type IconChoice } from "./appearance.ts";

export const accountTemplates = [
  { label: "Efectivo", kind: "cash", description: "Dinero en mano." },
  { label: "Banco", kind: "bank", description: "Caja de ahorro o cuenta bancaria." },
  { label: "Billetera virtual", kind: "wallet", description: "Saldo de una aplicación de pagos." },
  { label: "Otra", kind: "other", description: "Un método que no encaja en los anteriores." },
] as const satisfies ReadonlyArray<{
  label: string;
  kind: AccountKind;
  description: string;
}>;

export type AccountTemplate = {
  kind: (typeof accountTemplates)[number]["kind"];
  label: string;
  description: string;
  icon: IconChoice;
  iconColor: string;
};

export const defaultAccountTemplates: AccountTemplate[] = accountTemplates.map(template => ({
  ...template,
  icon: template.kind,
  iconColor: "#898781",
}));

export class AccountTemplateError extends Error {
  readonly code: string;
  constructor(code: string) { super("No se pudieron cargar las plantillas de cuenta"); this.code = code; }
}

export async function listAccountTemplates(client: SupabaseClient, userId: string): Promise<AccountTemplate[]> {
  const { data, error } = await client.from("account_template_preferences")
    .select("kind,name,icon,icon_color").eq("user_id", userId);
  if (error && error.code !== "PGRST205" && error.code !== "42P01") throw new AccountTemplateError(error.code);
  const overrides = new Map((data ?? []).map(row => [row.kind, row]));
  return accountTemplates.map(template => {
    const override = overrides.get(template.kind);
    return {
      ...template,
      label: typeof override?.name === "string" ? override.name : template.label,
      icon: isIconChoice(override?.icon) ? override.icon : template.kind,
      iconColor: isIconColor(override?.icon_color) ? override.icon_color : "#898781",
    };
  });
}

export function parseAccountTemplate(form: FormData) {
  const kind = form.get("kind");
  const name = form.get("name");
  const icon = form.get("icon");
  const iconColor = form.get("icon_color");
  if (!accountTemplates.some(template => template.kind === kind)) return { error: "Tipo de método inválido." } as const;
  if (typeof name !== "string" || !name.trim() || name.trim().length > 120) return { error: "El nombre debe tener entre 1 y 120 caracteres." } as const;
  if (!isIconChoice(icon) || !isIconColor(iconColor)) return { error: "Elegí un icono y color válidos." } as const;
  return { value: { kind: kind as AccountTemplate["kind"], name: name.trim(), icon, icon_color: iconColor } } as const;
}

export async function saveAccountTemplate(client: SupabaseClient, userId: string, input: { kind: AccountTemplate["kind"]; name: string; icon: IconChoice; icon_color: string }): Promise<void> {
  const { error } = await client.from("account_template_preferences")
    .upsert({ ...input, user_id: userId }, { onConflict: "user_id,kind" });
  if (error) throw new AccountTemplateError(error.code);
}
