"use client";

import { useTranslations } from "next-intl";
import { passwordMinLength } from "@/shared/lib/app/password-min-length";
import {
  authErrorMessageKey,
  type AuthErrorLike,
} from "@/shared/lib/auth/error-messages";

export function useAuthErrorMessage(): (
  error: AuthErrorLike | null | undefined,
  fallback: string,
) => string {
  const t = useTranslations();
  return (error, fallback) => {
    const key = authErrorMessageKey(error);
    return key === null ? fallback : t(key, { min: passwordMinLength() });
  };
}
