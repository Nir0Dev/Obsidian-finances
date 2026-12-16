import { SignUp } from "@clerk/nextjs";
import { AccessShell } from "@/features/auth/access-shell";

export default function SignUpPage() {
  return (
    <AccessShell label="Crear una cuenta de acceso">
      <SignUp />
    </AccessShell>
  );
}
