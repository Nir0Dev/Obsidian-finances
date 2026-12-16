import { SignIn } from "@clerk/nextjs";
import { AccessShell } from "@/features/auth/access-shell";

export default function SignInPage() {
  return (
    <AccessShell label="Iniciar sesión">
      <SignIn />
    </AccessShell>
  );
}
