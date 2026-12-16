"use server";

import { auth } from "@clerk/nextjs/server";
import { listOwnAccounts } from "@/features/accounts/accounts";
import { listOwnCategories } from "@/features/categories/categories";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function loadMovementOptions() {
  const { userId } = await auth.protect();
  const client = createServerSupabaseClient();
  const [accounts, categories] = await Promise.all([
    listOwnAccounts(client, userId),
    listOwnCategories(client, userId),
  ]);
  return { accounts, categories };
}
