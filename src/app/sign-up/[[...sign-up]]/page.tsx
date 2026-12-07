import { SignUp } from "@clerk/nextjs";
import { AccessShell } from "@/components/access-shell";

export default function SignUpPage() {
  return (
    <AccessShell label="Crear una cuenta de acceso">
      <SignUp />
    </AccessShell>
  );
}
