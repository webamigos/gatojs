"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";

export function MethodsSection({ children }: { children: ReactNode }) {
  const t = useTranslations("auth");

  return (
    <div className="mt-4 space-y-4">
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <div className="h-px flex-1 bg-border" />
        <span>{t("or-continue-with")}</span>
        <div className="h-px flex-1 bg-border" />
      </div>
      {children}
    </div>
  );
}
