import "server-only";
import { auth } from "@clerk/nextjs/server";
import { createClerkSupabaseClient } from "./client";

export function createServerSupabaseClient() {
  return createClerkSupabaseClient(async () => (await auth()).getToken());
}
