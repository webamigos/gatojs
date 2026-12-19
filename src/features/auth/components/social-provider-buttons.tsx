"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { defaultLocale } from "@/i18n/config";
import { authClient } from "@/shared/lib/auth/client";
import { socialCallbackUrls } from "../lib/social-redirects";
import { SocialProviderIcon } from "./social-provider-icon";

interface SocialProviderButtonsProps {
  providers: readonly { id: string; label: string }[];
  mode: "sign-in" | "sign-up";
  locale: string;
  next?: string;
  invitationId?: string;
}

export function SocialProviderButtons({
  providers,
  mode,
  locale,
  next,
  invitationId,
}: SocialProviderButtonsProps): ReactNode {
  const t = useTranslations("auth");

  if (providers.length === 0) {
    return null;
  }

  async function start(provider: string) {
    const urls = socialCallbackUrls({
      mode,
      locale,
      defaultLocale,
      next,
      invitationId,
      provider,
    });
    try {
      const result = await authClient.signIn.social({
        provider,
        ...urls,
        requestSignUp: mode === "sign-up",
        additionalData:
          mode === "sign-up" && invitationId !== undefined
            ? { invitationId }
            : {},
      });
      if (result?.error) {
        toast.error(t("error-social-generic"));
      }
    } catch {
      toast.error(t("error-social-generic"));
    }
  }

  return (
    <div className="grid gap-2">
      {providers.map(({ id, label }) => (
        <Button
          key={id}
          type="button"
          variant="outline"
          className="w-full"
          onClick={() => start(id)}
        >
          <SocialProviderIcon providerId={id} />
          {t("continue-with", { provider: label })}
        </Button>
      ))}
    </div>
  );
}
