import { useTranslations } from "next-intl";
import { formatCalendarDay } from "@/shared/lib/timezone";

interface Period {
  validFrom: string | null;
  validTo: string | null;
}

export function usePeriodText(locale: string): (period: Period) => string {
  const t = useTranslations("catalog");
  const day = (value: string) => formatCalendarDay(value, locale);
  return ({ validFrom, validTo }) => {
    if (validFrom !== null && validTo !== null) {
      return t("period-between", { from: day(validFrom), to: day(validTo) });
    }
    if (validFrom !== null) {
      return t("period-from", { from: day(validFrom) });
    }
    return validTo === null
      ? t("period-always")
      : t("period-to", { to: day(validTo) });
  };
}
