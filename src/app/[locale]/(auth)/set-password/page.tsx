import { Suspense } from "react";
import { SetPasswordForm } from "@/features/auth/components/set-password-form";
import { redirectWhenPasswordsOff } from "@/features/auth/lib/redirect-when-passwords-off";

interface SetPasswordPageProps {
  params: Promise<{ locale: string }>;
}

export default async function SetPasswordPage({
  params,
}: SetPasswordPageProps) {
  const { locale } = await params;
  redirectWhenPasswordsOff(locale);
  return (
    <Suspense fallback={null}>
      <SetPasswordForm />
    </Suspense>
  );
}
