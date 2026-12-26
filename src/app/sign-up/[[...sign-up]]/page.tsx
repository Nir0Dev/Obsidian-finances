import { SignUp } from "@clerk/nextjs";
import { AccessShell } from "@/features/auth/access-shell";
import { SignUpLegalGate } from "@/features/legal/sign-up-legal-gate";

export default function SignUpPage() {
  return (
    <AccessShell label="Crear una cuenta de acceso">
      <SignUpLegalGate>
        <SignUp />
      </SignUpLegalGate>
    </AccessShell>
  );
}
