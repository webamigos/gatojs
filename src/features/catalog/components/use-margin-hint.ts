import { useLocale, useTranslations } from "next-intl";
import { formatPercent } from "@/shared/lib/numbers";

export function useMarginHint(defaultMinMarginPercent: string | null): string {
  const t = useTranslations("catalog");
  const locale = useLocale();
  return defaultMinMarginPercent === null
    ? t("product-margin-hint-none")
    : t("product-margin-hint", {
        percent: formatPercent(defaultMinMarginPercent, locale),
      });
}
