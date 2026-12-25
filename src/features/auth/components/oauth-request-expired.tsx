"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";

export function OAuthRequestExpired() {
  const t = useTranslations("auth");

  return (
    <div role="alert" className="mb-4 space-y-2 text-sm">
      <p className="text-destructive">{t("error-oauth-request-expired")}</p>
      <Link href="/sign-in" className="text-primary underline">
        {t("sign-in-without-connecting")}
      </Link>
    </div>
  );
}
