import { Archive } from "lucide-react";
import { useTranslations } from "next-intl";

export function ArchivedProductNotice({ archivedOn }: { archivedOn: string }) {
  const t = useTranslations("catalog");
  return (
    <div className="flex items-start gap-3 rounded-lg border bg-muted p-4 text-sm">
      <Archive className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <p className="font-medium">{t("archived-on", { date: archivedOn })}</p>
    </div>
  );
}
