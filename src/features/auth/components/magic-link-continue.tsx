"use client";

import { useTranslations } from "next-intl";
import type { Locale } from "@/i18n/config";
import { Button } from "@/components/ui/button";
import { magicLinkVerifyUrl } from "../lib/magic-link-verify-url";

export interface MagicLinkContinueProps {
  email: string;
  token: string;
  next: string | undefined;
  locale: Locale;
  homePath: string;
}

export function MagicLinkContinue({
  email,
  token,
  next,
  locale,
  homePath,
}: MagicLinkContinueProps) {
  const t = useTranslations("auth");

  function onContinue() {
    window.location.assign(
      magicLinkVerifyUrl({ token, next, locale, homePath }),
    );
  }

  return (
    <Button
      type="button"
      className="h-auto min-h-8 w-full py-1 whitespace-normal wrap-anywhere"
      onClick={onContinue}
    >
      {t("magic-link-continue", { email })}
    </Button>
  );
}
