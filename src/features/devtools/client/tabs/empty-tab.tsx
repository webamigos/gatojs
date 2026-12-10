import { useTranslations } from "next-intl";
import { GatoEye } from "../gato-eye";

export function EmptyTab() {
  const t = useTranslations("empty");
  return (
    <div className="flex h-full min-h-24 flex-col items-center justify-center gap-2 text-center">
      <GatoEye variant="mono" className="size-8 text-muted-foreground/40" />
      <p className="text-sm font-medium text-foreground">{t("title")}</p>
      <p className="max-w-sm text-xs text-muted-foreground">{t("hint")}</p>
    </div>
  );
}
