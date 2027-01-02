import { useLocale, useTranslations } from "next-intl";
import type { PersonFields } from "../contracts/person.types";
import { addressText } from "./address-text";
import { SectionCard } from "./section-card";

export function PersonDetailsView({ person }: { person: PersonFields }) {
  const t = useTranslations("contacts");
  const locale = useLocale();
  const { firstName, lastName, email, phone } = person;
  const rows = [
    [t("field-first-name"), firstName],
    [t("field-last-name"), lastName],
    [t("field-email"), email],
    [t("field-phone"), phone],
    [t("section-address"), addressText(person, locale)],
  ] as const;
  return (
    <SectionCard title={t("section-person")}>
      <dl className="grid gap-4 sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label} className="min-w-0 space-y-1">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="wrap-anywhere whitespace-pre-line">
              {value ?? t("not-given")}
            </dd>
          </div>
        ))}
      </dl>
    </SectionCard>
  );
}
