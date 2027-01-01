"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

export function LinkErrorPage({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations("share-links");
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-medium text-balance">{t("visitor-error")}</h1>
      <Button onClick={onRetry}>{t("visitor-retry")}</Button>
    </div>
  );
}
