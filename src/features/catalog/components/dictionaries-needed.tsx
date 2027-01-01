import { useTranslations } from "next-intl";
import { buttonVariants } from "@/components/ui/button-variants";
import { Link } from "@/i18n/routing";

interface DictionariesNeededProps {
  hasUnits: boolean;
  hasRates: boolean;
}

export function DictionariesNeeded({
  hasUnits,
  hasRates,
}: DictionariesNeededProps) {
  const t = useTranslations("catalog");
  return (
    <div className="space-y-4">
      {!hasRates && <p>{t("tax-rate-needed")}</p>}
      {!hasUnits && <p>{t("unit-needed")}</p>}
      <Link href="/catalog/settings" className={buttonVariants()}>
        {t("settings-open")}
      </Link>
    </div>
  );
}
