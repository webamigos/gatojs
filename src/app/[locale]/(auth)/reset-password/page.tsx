import { Suspense } from "react";
import { Slot } from "@/shared/components/slot";
import {
  authPageViewer,
  hasVisibleContributions,
} from "@/features/auth/lib/anonymous-slots";
import { ResetPasswordForm } from "@/features/auth/components/reset-password-form";

interface ResetPasswordPageProps {
  params: Promise<{ locale: string }>;
}

export default async function ResetPasswordPage({
  params,
}: ResetPasswordPageProps) {
  const { locale } = await params;
  const viewer = authPageViewer();
  return (
    <Suspense fallback={null}>
      <ResetPasswordForm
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
