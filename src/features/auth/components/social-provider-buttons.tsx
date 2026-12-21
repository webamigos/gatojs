"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { defaultLocale } from "@/i18n/config";
import { authClient } from "@/shared/lib/auth/client";
import { socialCallbackUrls } from "../lib/social-redirects";
import { useAuthFormContext } from "./auth-form-context";
import { SocialProviderIcon } from "./social-provider-icon";

interface SocialProviderButtonsProps {
  providers: readonly { id: string; label: string }[];
  mode: "sign-in" | "sign-up";
  locale: string;
  next?: string;
  invitationId?: string;
  passwordEnabled?: boolean;
}

export function SocialProviderButtons({
  providers,
  mode,
  locale,
  next,
  invitationId,
  passwordEnabled = true,
}: SocialProviderButtonsProps): ReactNode {
  const t = useTranslations("auth");
  const { collectSignupFields } = useAuthFormContext();
  const failureText = passwordEnabled
    ? t("error-social-generic")
    : t("error-social-generic-passwords-off");

  if (providers.length === 0) {
    return null;
  }

  async function signUpData(): Promise<Record<string, unknown> | null> {
    const signupFields = await collectSignupFields();
    if (signupFields === null) {
      return null;
    }
    return {
      ...(invitationId === undefined ? {} : { invitationId }),
      ...(Object.keys(signupFields).length === 0 ? {} : { signupFields }),
    };
  }

  async function start(provider: string) {
    const additionalData = mode === "sign-up" ? await signUpData() : {};
    if (additionalData === null) {
      return;
    }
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
        additionalData,
      });
      if (result?.error) {
        toast.error(failureText);
      }
    } catch {
      toast.error(failureText);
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
