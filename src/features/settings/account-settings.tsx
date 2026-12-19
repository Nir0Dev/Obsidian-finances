"use client";

import { UserAvatar, useClerk, useUser } from "@clerk/nextjs";
import { Surface } from "@/components/surface";

export function AccountSettings({ children }: { children: React.ReactNode }) {
  const { user } = useUser();
  const { openUserProfile } = useClerk();

  return (
    <section aria-labelledby="account-settings-title" className="flex min-w-0 flex-col">
      <Surface className="account-settings flex-1">
        <h2 id="account-settings-title" className="border-b border-[var(--line)] pb-3 text-lg font-medium text-[var(--ink)]">Mi cuenta</h2>
        <div className="account-settings-info">
          <UserAvatar />
          <div className="min-w-0">
            <p className="text-sm font-medium">{user?.fullName || user?.username || "Mi cuenta"}</p>
            <p className="mt-1 text-sm text-[var(--muted)]">{user?.primaryEmailAddress?.emailAddress}</p>
          </div>
        </div>
        <div className="flex flex-col gap-3">
          <button type="button" className="button-secondary" onClick={() => openUserProfile()}>Editar perfil</button>
          <button type="button" className="button-secondary" onClick={() => openUserProfile({ __experimental_startPath: "/security" })}>Contraseña y seguridad</button>
        </div>
        {children}
      </Surface>
    </section>
  );
}
