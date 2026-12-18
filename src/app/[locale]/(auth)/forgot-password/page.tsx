import { Slot } from "@/shared/components/slot";
import {
  authPageViewer,
  hasVisibleContributions,
} from "@/features/auth/lib/anonymous-slots";
import { OverridableForgotPasswordForm } from "@/features/auth/components/overridable-forms";

interface ForgotPasswordPageProps {
  params: Promise<{ locale: string }>;
}

export default async function ForgotPasswordPage({
  params,
}: ForgotPasswordPageProps) {
  const { locale } = await params;
  const viewer = authPageViewer();
  return (
    <OverridableForgotPasswordForm
      viewer={viewer}
      slots={{
        header: hasVisibleContributions("auth.forgot-password.header") ? (
          <Slot
            id="auth.forgot-password.header"
            context={{ locale }}
            viewer={viewer}
          />
        ) : undefined,
        footer: hasVisibleContributions("auth.forgot-password.footer") ? (
          <Slot
            id="auth.forgot-password.footer"
            context={{ locale }}
            viewer={viewer}
          />
        ) : undefined,
      }}
    />
  );
}
