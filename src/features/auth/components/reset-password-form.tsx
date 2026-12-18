"use client";

import { useTranslations } from "next-intl";
import type { AuthFormSlots } from "./auth-form-slots";
import { PasswordTokenForm } from "./password-token-form";

interface ResetPasswordFormProps {
  slots?: AuthFormSlots;
}

export function ResetPasswordForm({ slots }: ResetPasswordFormProps) {
  const t = useTranslations("auth");

  return (
    <PasswordTokenForm
      title={t("reset-password-title")}
      description={t("reset-password-description")}
      expiredTitle={t("reset-password-expired-title")}
      expiredDescription={t("reset-password-expired-description")}
      slots={slots}
    />
  );
}
