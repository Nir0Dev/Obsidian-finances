import { SignIn } from "@clerk/nextjs";
import { AccessShell } from "@/components/access-shell";

export default function SignInPage() {
  return (
    <AccessShell label="Iniciar sesión">
      <SignIn />
    </AccessShell>
  );
}
