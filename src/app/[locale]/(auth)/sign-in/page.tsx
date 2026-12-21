import { env } from "@/env";
import gatoConfig from "@/gato.config";
import { resolveAuthSettings } from "@/shared/lib/modules/gato-config-auth";
import { Slot } from "@/shared/components/slot";
import {
  authPageViewer,
  hasVisibleContributions,
} from "@/features/auth/lib/anonymous-slots";
import { signInPageMessages } from "@/features/auth/lib/sign-in-page-notice";
import { OverridableSignInForm } from "@/features/auth/components/overridable-forms";

interface SignInPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{
    next?: string | string[];
    error?: string | string[];
    provider?: string | string[];
    method?: string | string[];
    verified?: string | string[];
    email?: string | string[];
  }>;
}

export default async function SignInPage({
  params,
  searchParams,
}: SignInPageProps) {
  const { locale } = await params;
  const viewer = authPageViewer();
  const query = await searchParams;
  const rawNext = query.next;
  const next = Array.isArray(rawNext) ? rawNext[0] : rawNext;
  const rawEmail = query.email;
  const email = Array.isArray(rawEmail) ? rawEmail[0] : rawEmail;
  const { magicLink, passwordEnabled } = resolveAuthSettings(gatoConfig);
  const { error, notice } = signInPageMessages(query, passwordEnabled);
  return (
    <OverridableSignInForm
      viewer={viewer}
      next={next}
      error={error}
      notice={notice}
      email={email}
      magicLink={magicLink ?? undefined}
      passwordEnabled={passwordEnabled}
      signUpOpen={env.AUTH_PUBLIC_SIGNUP}
      slots={{
        header: hasVisibleContributions("auth.sign-in.header") ? (
          <Slot id="auth.sign-in.header" context={{ locale }} viewer={viewer} />
        ) : undefined,
        footer: hasVisibleContributions("auth.sign-in.footer") ? (
          <Slot id="auth.sign-in.footer" context={{ locale }} viewer={viewer} />
        ) : undefined,
        methods: hasVisibleContributions("auth.methods") ? (
          <Slot
            id="auth.methods"
            context={{ locale, mode: "sign-in", invitationId: undefined, next }}
            viewer={viewer}
          />
        ) : undefined,
      }}
    />
  );
}
