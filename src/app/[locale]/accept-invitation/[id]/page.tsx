import { headers } from "next/headers";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/routing";
import { passwordEnabled } from "@/shared/lib/app/password-enabled";
import { AcceptInvitationButton } from "@/features/organizations/components/accept-invitation-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button-variants";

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
    const signUpHref = passwordEnabled()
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
            <div className="flex gap-2">
              <Link href={signInHref} className={buttonVariants()}>
                {t("accept-sign-in")}
              </Link>
              <Link
                href={signUpHref}
                className={buttonVariants({ variant: "outline" })}
              >
                {t("accept-sign-up")}
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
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
