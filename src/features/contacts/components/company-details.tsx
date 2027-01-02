import { useLocale, useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import type { CompanyDetails } from "../contracts/company.types";
import { countryName } from "../country-options";

function addressOf(
  { street, postalCode, city, country }: CompanyDetails,
  locale: string,
): string | null {
  const town = [postalCode, city].filter(Boolean).join(" ");
  const lines = [street, town, country && countryName(country, locale)];
  return lines.filter(Boolean).join("\n") || null;
}

export function CompanyDetailsView({ company }: { company: CompanyDetails }) {
  const t = useTranslations("contacts");
  const locale = useLocale();
  const { identifierValue, owner, group, email, phone, website } = company;
  const rows = [
    [t("field-identifier"), identifierValue],
    [t("field-group"), group?.label],
    [t("field-owner"), owner?.label],
    [t("section-address"), addressOf(company, locale)],
    [t("field-email"), email],
    [t("field-phone"), phone],
  ] as const;
  return (
    <Card>
      <CardContent>
        <dl className="grid gap-4 sm:grid-cols-2">
          {rows.map(([label, value]) => (
            <div key={label} className="min-w-0 space-y-1">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="whitespace-pre-line wrap-anywhere">
                {value ?? t("not-given")}
              </dd>
            </div>
          ))}
          <div className="min-w-0 space-y-1">
            <dt className="text-sm text-muted-foreground">
              {t("field-website")}
            </dt>
            <dd className="wrap-anywhere">
              {website === null ? (
                t("not-given")
              ) : (
                <a
                  href={website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-4"
                >
                  {website}
                </a>
              )}
            </dd>
          </div>
        </dl>
      </CardContent>
    </Card>
  );
}
