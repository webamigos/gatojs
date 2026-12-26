import { headers } from "next/headers";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link, redirect } from "@/i18n/routing";
import { readInvitationLinkValue } from "@/shared/lib/auth/invitation-link-value";
import { homePath } from "@/shared/lib/app/home-path";
import { passwordEnabled } from "@/shared/lib/app/password-enabled";
import { AcceptInvitationButton } from "@/features/organizations/components/accept-invitation-button";
import { hasJoinedByInvitation } from "@/features/organizations/services/queries/get-joined-invitation-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button-variants";
import { cn } from "@/shared/lib/utils";

interface AcceptInvitationPageProps {
  params: Promise<{ locale: string; id: string }>;
}

export default async function AcceptInvitationPage({
  params,
}: AcceptInvitationPageProps) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const requestHeaders = await headers();
  const { auth } = await import("@/shared/lib/auth");
  const t = await getTranslations("organizations");

  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session?.user) {
    const signInHref = {
      pathname: "/sign-in",
      query: { next: "/accept-invitation/" + encodeURIComponent(id) },
    };
    const passwords = passwordEnabled();
    const signUpOffered =
      !passwords || typeof readInvitationLinkValue(id)?.proof === "string";
    const signUpHref = passwords
      ? { pathname: "/sign-up", query: { invitationId: id } }
      : signInHref;
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>{t("accept-title")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {t("accept-description")}
            </p>
            {!signUpOffered && (
              <p className="text-sm">{t("accept-old-link")}</p>
            )}
            <div className="flex gap-2">
              <Link href={signInHref} className={buttonVariants()}>
                {t("accept-sign-in")}
              </Link>
              {signUpOffered && (
                <Link
                  href={signUpHref}
                  className={cn(buttonVariants({ variant: "outline" }))}
                >
                  {t("accept-sign-up")}
                </Link>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const joined = await hasJoinedByInvitation({
    linkValue: id,
    userId: session.user.id,
    email: session.user.email,
  });
  if (joined) {
    redirect({ href: homePath(), locale });
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>{t("accept-title")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            {t("accept-confirm-description")}
          </p>
          <AcceptInvitationButton invitationId={id} />
        </CardContent>
      </Card>
    </div>
  );
}
