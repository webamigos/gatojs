"use client";

import type { ComponentType } from "react";
import { useTranslations } from "next-intl";
import type { SignInFormProps } from "@/features/auth/components/sign-in-form";

export default function SignInFormPanel({
  Base,
  ...props
}: SignInFormProps & { Base: ComponentType<SignInFormProps> }) {
  const t = useTranslations("fixture");
  return (
    <div>
      <p>{t("sign-in-form-panel")}</p>
      <Base {...props} />
    </div>
  );
}
