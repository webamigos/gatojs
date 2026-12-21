import { redirect } from "@/i18n/routing";
import { socialErrorFromSearchParams } from "@/features/auth/lib/social-page-error";
import { OverridableSignUpForm } from "@/features/auth/components/overridable-forms";
import { Slot } from "@/shared/components/slot";
import {
  authPageViewer,
  hasVisibleContributions,
} from "@/features/auth/lib/anonymous-slots";
import { redirectWhenPasswordsOff } from "@/features/auth/lib/redirect-when-passwords-off";
import { env } from "@/env";

interface SignUpPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{
    invitationId?: string | string[];
    error?: string | string[];
    provider?: string | string[];
  }>;
}

export default async function SignUpPage({
  params,
  searchParams,
}: SignUpPageProps) {
  const { locale } = await params;
  redirectWhenPasswordsOff(locale);
  const viewer = authPageViewer();
  const query = await searchParams;
  const { invitationId } = query;
  const invitation = Array.isArray(invitationId)
    ? invitationId[0]
    : invitationId;

  if (!env.AUTH_PUBLIC_SIGNUP && !invitation) {
    redirect({ href: "/sign-in", locale });
  }

  return (
    <OverridableSignUpForm
      viewer={viewer}
      invitationId={invitation}
      error={socialErrorFromSearchParams(query)}
      slots={{
        header: hasVisibleContributions("auth.sign-up.header") ? (
          <Slot
            id="auth.sign-up.header"
            context={{ locale, invitationId: invitation }}
            viewer={viewer}
          />
        ) : undefined,
        footer: hasVisibleContributions("auth.sign-up.footer") ? (
          <Slot
            id="auth.sign-up.footer"
            context={{ locale, invitationId: invitation }}
            viewer={viewer}
          />
        ) : undefined,
        methods: hasVisibleContributions("auth.methods") ? (
          <Slot
            id="auth.methods"
            context={{
              locale,
              mode: "sign-up",
              invitationId: invitation,
              next: undefined,
            }}
            viewer={viewer}
          />
        ) : undefined,
      }}
    />
  );
}
