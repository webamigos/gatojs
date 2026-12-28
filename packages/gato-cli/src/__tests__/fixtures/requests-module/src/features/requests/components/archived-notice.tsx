import { Archive } from "lucide-react";
import { useTranslations } from "next-intl";

interface ArchivedNoticeProps {
  archivedOn: string;
  reason: string | null;
}

export function ArchivedNotice({ archivedOn, reason }: ArchivedNoticeProps) {
  const t = useTranslations("requests");
  return (
    <div className="flex max-w-2xl items-start gap-3 rounded-lg border bg-muted p-4 text-sm">
      <Archive className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 space-y-1">
        <p className="font-medium">{t("archived-on", { date: archivedOn })}</p>
        {reason !== null && (
          <p className="whitespace-pre-line wrap-anywhere">
            {t("archived-reason", { reason })}
          </p>
        )}
      </div>
    </div>
  );
}
