import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getOwnProfile, saveProfileCurrency, type ProfileCurrency } from "./profile";
import { ProfileCurrencyForm } from "./profile-currency-form";

async function saveCurrency(_previous: string, form: FormData) {
  "use server";
  const { userId } = await auth.protect();
  const currency = form.get("default_currency");
  if (currency !== "ARS" && currency !== "USD") return "Elegí ARS o USD.";
  try {
    await saveProfileCurrency(createServerSupabaseClient(), userId, currency);
  } catch {
    return "No pudimos guardar la moneda principal.";
  }
  revalidatePath("/dashboard", "layout");
  return "Moneda principal guardada.";
}

export async function ProfileCurrencySettings({ userId }: { userId: string }) {
  let selection: ProfileCurrency | null = null;
  try {
    selection = (await getOwnProfile(createServerSupabaseClient(), userId)).default_currency;
  } catch {
    // Keep the rest of Settings available if the profile could not be loaded.
  }
  return selection
    ? <ProfileCurrencyForm action={saveCurrency} selection={selection} />
    : <p role="status" className="mt-4 text-sm text-[var(--muted)]">No pudimos cargar la moneda principal.</p>;
}
