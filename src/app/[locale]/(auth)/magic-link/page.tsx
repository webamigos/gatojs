import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { defaultLocale, locales, type Locale } from "@/i18n/config";
import { Link } from "@/i18n/routing";
import { homePath } from "@/shared/lib/app/home-path";
import { twoFactorEnabled } from "@/shared/lib/app/two-factor-enabled";
import {
  magicLinkEmailForToken,
  needsSecondFactor,
} from "@/shared/lib/auth/magic-link-preview";
import { withNextParam } from "@/shared/lib/auth/safe-next-path";
import { MagicLinkContinue } from "@/features/auth/components/magic-link-continue";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const metadata: Metadata = { referrer: "no-referrer" };

interface MagicLinkPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{
    token?: string | string[];
    next?: string | string[];
  }>;
}

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function supportedLocale(value: string): Locale {
  return locales.find((locale) => locale === value) ?? defaultLocale;
}

async function emailForToken(
  token: string | undefined,
): Promise<string | null> {
  if (token === undefined || token === "") {
    return null;
  }
  return magicLinkEmailForToken(token, new Date());
}

export default async function MagicLinkPage({
  params,
  searchParams,
}: MagicLinkPageProps) {
  const { locale: rawLocale } = await params;
  const locale = supportedLocale(rawLocale);
  setRequestLocale(locale);
  const query = await searchParams;
  const token = firstValue(query.token);
  const email = await emailForToken(token);
  const t = await getTranslations("auth");

  if (token === undefined || email === null) {
    return (
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>{t("magic-link-invalid-title")}</CardTitle>
          <CardDescription role="alert" className="text-destructive">
            {t("error-magic-link-invalid")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/sign-in" className="text-sm text-primary underline">
            {t("forgot-password-back")}
          </Link>
        </CardContent>
      </Card>
    );
  }

  if (twoFactorEnabled() && (await needsSecondFactor(email))) {
    return (
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>{t("two-factor-title")}</CardTitle>
          <CardDescription>{t("error-second-factor")}</CardDescription>
        </CardHeader>
        <CardContent>
          <Link
            href={withNextParam("/sign-in", firstValue(query.next))}
            className="text-sm text-primary underline"
          >
            {t("forgot-password-back")}
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>{t("magic-link-continue-title")}</CardTitle>
        <CardDescription className="wrap-anywhere">
          {t("magic-link-continue-description", { email })}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <MagicLinkContinue
          email={email}
          token={token}
          next={firstValue(query.next)}
          locale={locale}
          homePath={homePath()}
        />
        <p className="text-center text-sm">
          <Link href="/sign-in" className="text-primary underline">
            {t("magic-link-not-me")}
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
