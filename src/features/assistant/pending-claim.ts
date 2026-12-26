import type { SupabaseClient } from "@supabase/supabase-js";

export type PendingActionClaimOutcome =
  | { status: "claimed" }
  | { status: "already_handled" }
  | { status: "error"; error: string };

/**
 * Atomically claims a pendingAction's actionId so concurrent confirmations never double-execute.
 * Fails closed: if the RPC errors or returns nothing, callers MUST abort and release claims rather than continuing.
 */
export async function claimPendingActionRequest(
  service: Pick<SupabaseClient, "rpc">,
  userId: string,
  actionId: string,
): Promise<PendingActionClaimOutcome> {
  const { data, error } = await service.rpc("assistant_claim_request", {
    p_user_id: userId,
    p_request_id: actionId,
  });
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row) {
    return {
      status: "error",
      error: "No pudimos verificar la confirmación pendiente. Intentá nuevamente.",
    };
  }
  if (!row.claimed) {
    return { status: "already_handled" };
  }
  return { status: "claimed" };
}
