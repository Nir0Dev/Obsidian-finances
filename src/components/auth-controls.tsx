import { Show, SignInButton, SignUpButton, UserButton } from "@clerk/nextjs";
import { Suspense } from "react";

export function AuthControls() {
  return (
    <Suspense>
      <Show when="signed-out">
        <div className="flex items-center gap-3">
          <SignInButton>
            <button className="text-xs text-[var(--muted)] transition hover:text-white">Ingresar</button>
          </SignInButton>
          <SignUpButton>
            <button className="rounded-md border border-[var(--line)] px-3 py-2 text-xs text-white transition hover:bg-white/[0.06]">Crear cuenta</button>
          </SignUpButton>
        </div>
      </Show>
      <Show when="signed-in">
        <UserButton />
      </Show>
    </Suspense>
  );
}
