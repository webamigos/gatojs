"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

export function FormErrorPage({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations("inquiries");
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-medium text-balance">{t("form-error")}</h1>
      <Button onClick={onRetry}>{t("form-retry")}</Button>
    </div>
  );
}
