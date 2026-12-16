"use client";

import { UserAvatar, useClerk, useUser } from "@clerk/nextjs";
import { Surface } from "@/components/surface";

export function AccountSettings() {
  const { user } = useUser();
  const { openUserProfile } = useClerk();

  return (
    <section aria-labelledby="account-settings-title" className="pt-6">
      <h2 id="account-settings-title" className="mb-3 text-lg font-medium text-[var(--ink)]">Mi cuenta</h2>
      <Surface className="account-settings">
        <div className="account-settings-info">
          <UserAvatar />
          <div className="min-w-0">
            <p className="text-sm font-medium">{user?.fullName || user?.username || "Mi cuenta"}</p>
            <p className="mt-1 text-sm text-[var(--muted)]">{user?.primaryEmailAddress?.emailAddress}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="button" className="button-secondary" onClick={() => openUserProfile()}>Editar perfil</button>
          <button type="button" className="button-secondary" onClick={() => openUserProfile({ __experimental_startPath: "/security" })}>Contraseña y seguridad</button>
        </div>
      </Surface>
    </section>
  );
}
