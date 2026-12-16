"use client";

import { useActionState } from "react";
import type { Account } from "@/features/accounts/accounts";
import type { Transfer } from "@/features/movements/transfers/transfers";
import { DialogSuccess } from "@/components/dialog-success";
import { assignTransferAccounts } from "./assign-transfer-action";

export function AssignTransfer({ transfer, accounts }: { transfer: Transfer; accounts: Account[] }) {
  const [state, action, pending] = useActionState(assignTransferAccounts, { status: "idle" as const, message: "" });
  const available = accounts.filter(account => account.currency_code === transfer.currency_code);
  return <form action={action} className="space-y-4">
    <DialogSuccess state={state} />
    <input type="hidden" name="id" value={transfer.id} />
    <p className="text-sm text-[var(--muted)]">Completá las dos cuentas de esta transferencia en {transfer.currency_code}. Se conservan el importe, la fecha y la descripción.</p>
    {(["account_id", "transfer_account_id"] as const).map(field => <label key={field} className="block text-sm">
      {field === "account_id" ? "Cuenta de origen" : "Cuenta de destino"}
      <select required name={field} defaultValue={transfer[field] ?? ""} disabled={pending} className="mt-2 w-full rounded-md border border-[var(--line)] bg-[var(--canvas)] p-3">
        <option value="">Elegir cuenta</option>
        {available.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
      </select>
    </label>)}
    <button disabled={pending || available.length < 2} className="button-primary">{pending ? "Guardando…" : "Asignar cuentas"}</button>
    <p role="status">{state.message}</p>
  </form>;
}
