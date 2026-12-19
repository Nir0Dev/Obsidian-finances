export function isPushEnabled() {
  return Boolean(
    /^B[A-Za-z0-9_-]{86}$/.test(process.env.PUSH_VAPID_PUBLIC_KEY ?? "") &&
    process.env.PUSH_VAPID_PRIVATE_KEY && process.env.PUSH_VAPID_CONTACT &&
    process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL
  );
}