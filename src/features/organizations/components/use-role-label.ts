"use client";

import { useCallback } from "react";
import { useLocale, useTranslations } from "next-intl";
import gatoConfig from "@/gato.config";
import { defaultLocale } from "@/i18n/config";
import { labelCatalog, roleLabel } from "./role-label";

const catalog = labelCatalog(gatoConfig);

export function useRoleLabel(): (role: string) => string {
  const t = useTranslations("organizations");
  const locale = useLocale();
  return useCallback(
    (role: string) =>
      roleLabel({
        role,
        locale,
        defaultLocale,
        catalog,
        t: (key, values) => t(key, values),
      }),
    [t, locale],
  );
}
