"use client";

import { useTranslations } from "next-intl";
import type { AuthFormSlots } from "./auth-form-slots";
import { PasswordTokenForm } from "./password-token-form";

export interface ResetPasswordFormProps {
  token?: string;
  slots?: AuthFormSlots;
}

export function ResetPasswordForm({ token, slots }: ResetPasswordFormProps) {
  const t = useTranslations("auth");

  return (
    <PasswordTokenForm
      title={t("reset-password-title")}
      description={t("reset-password-description")}
      expiredTitle={t("reset-password-expired-title")}
      expiredDescription={t("reset-password-expired-description")}
      token={token}
      slots={slots}
    />
  );
}
