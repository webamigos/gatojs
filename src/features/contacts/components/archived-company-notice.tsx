import { Archive } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import type { CompanyDetails } from "../contracts/company.types";

interface ArchivedCompanyNoticeProps {
  archivedOn: string;
  duplicateOf: CompanyDetails["duplicateOf"];
}

export function ArchivedCompanyNotice({
  archivedOn,
  duplicateOf,
}: ArchivedCompanyNoticeProps) {
  const t = useTranslations("contacts");
  return (
    <div className="flex items-start gap-3 rounded-lg border bg-muted p-4 text-sm">
      <Archive className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 space-y-1">
        <p className="font-medium">{t("archived-on", { date: archivedOn })}</p>
        {duplicateOf !== null && (
          <p className="wrap-anywhere">
            {t.rich("duplicate-of", {
              name: duplicateOf.name,
              company: (name) => (
                <Link
                  href={`/contacts/companies/${duplicateOf.id}`}
                  className="underline underline-offset-4"
                >
                  {name}
                </Link>
              ),
            })}
          </p>
        )}
      </div>
    </div>
  );
}
