import { Suspense } from "react";
import { Slot } from "@/shared/components/slot";
import {
  authPageViewer,
  hasVisibleContributions,
} from "@/features/auth/lib/anonymous-slots";
import { redirectWhenPasswordsOff } from "@/features/auth/lib/redirect-when-passwords-off";
import { OverridableResetPasswordForm } from "@/features/auth/components/overridable-forms";

interface ResetPasswordPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ token?: string | string[] }>;
}

export default async function ResetPasswordPage({
  params,
  searchParams,
}: ResetPasswordPageProps) {
  const { locale } = await params;
  redirectWhenPasswordsOff(locale);
  const viewer = authPageViewer();
  const { token: rawToken } = await searchParams;
  const token = Array.isArray(rawToken) ? rawToken[0] : rawToken;
  return (
    <Suspense fallback={null}>
      <OverridableResetPasswordForm
        viewer={viewer}
        token={token}
        slots={{
          header: hasVisibleContributions("auth.reset-password.header") ? (
            <Slot
              id="auth.reset-password.header"
              context={{ locale }}
              viewer={viewer}
            />
          ) : undefined,
          footer: hasVisibleContributions("auth.reset-password.footer") ? (
            <Slot
              id="auth.reset-password.footer"
              context={{ locale }}
              viewer={viewer}
            />
          ) : undefined,
        }}
      />
    </Suspense>
  );
}
