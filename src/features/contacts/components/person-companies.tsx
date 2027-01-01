import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Link } from "@/i18n/routing";
import type { PersonCompany } from "../contracts/person.types";
import { SectionCard } from "./section-card";

export function PersonCompanies({
  companies,
}: {
  companies: readonly PersonCompany[];
}) {
  const t = useTranslations("contacts");
  return (
    <SectionCard title={t("companies-title")}>
      {companies.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("person-companies-empty")}
        </p>
      ) : (
        <ul className="divide-y" aria-label={t("companies-title")}>
          {companies.map(({ id, name, jobTitle, isPrimary }) => (
            <li key={id} className="space-y-1 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/contacts/companies/${id}`}
                  className="font-medium wrap-anywhere underline-offset-4 hover:underline"
                >
                  {name}
                </Link>
                {isPrimary && (
                  <Badge variant="secondary">{t("main-person")}</Badge>
                )}
              </div>
              {jobTitle !== null && (
                <p className="text-sm wrap-anywhere text-muted-foreground">
                  {jobTitle}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}
