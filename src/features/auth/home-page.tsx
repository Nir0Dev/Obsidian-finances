import { SignIn } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { AccessShell } from "@/features/auth/access-shell";

export default function Home() {
  return (
    <AccessShell label="Acceso a Obsidian Finances" intro={
      <div className="mb-6 text-center sm:mb-8">
        <h1 className="text-2xl text-[var(--ink)]">Tus finanzas, en un solo lugar</h1>
        <p className="mt-3 text-sm text-[var(--muted)]">Organizá tus cuentas, registrá ingresos y gastos y consultá tus saldos en pesos y dólares por separado.</p>
      </div>
    }>
      <Access />
    </AccessShell>
  );
}

async function Access() {
  const { userId } = await auth();
  if (userId) redirect("/dashboard");

  return <SignIn routing="hash" signUpUrl="/sign-up" forceRedirectUrl="/dashboard" />;
}
