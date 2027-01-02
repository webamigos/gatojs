import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import type { ContactMatch, InquiryDetails } from "../contracts/inquiry.types";
import { LinkContact } from "./link-contact";
import { SectionCard } from "./section-card";

interface ContactCardProps {
  inquiry: InquiryDetails;
  matches: readonly ContactMatch[] | null;
  canOpenContacts: boolean;
  actions: ReactNode;
}

interface ContactLinkProps {
  href: string;
  name: string;
  isLink: boolean;
}

function ContactLink({ href, name, isLink }: ContactLinkProps) {
  return isLink ? (
    <Link href={href} className="underline underline-offset-4">
      {name}
    </Link>
  ) : (
    name
  );
}

export function ContactCard({
  inquiry,
  matches,
  canOpenContacts,
  actions,
}: ContactCardProps) {
  const t = useTranslations("inquiries");
  const { contact } = inquiry;
  if (contact === null) {
    return (
      <SectionCard title={t("section-contact")}>
        {matches === null ? (
          <p className="text-sm text-muted-foreground">{t("contact-none")}</p>
        ) : (
          <LinkContact inquiry={inquiry} matches={matches} />
        )}
      </SectionCard>
    );
  }
  const { personId, personName, company } = contact;
  return (
    <SectionCard title={t("section-contact")}>
      <div className="space-y-4">
        <dl className="grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-sm text-muted-foreground">
              {t("contact-person")}
            </dt>
            <dd className="wrap-anywhere">
              <ContactLink
                href={`/contacts/people/${personId}`}
                name={personName ?? t("sender-erased")}
                isLink={canOpenContacts}
              />
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">
              {t("contact-company")}
            </dt>
            <dd className="wrap-anywhere">
              {company === null ? (
                t("contact-private")
              ) : (
                <ContactLink
                  href={`/contacts/companies/${company.id}`}
                  name={company.name}
                  isLink={canOpenContacts}
                />
              )}
            </dd>
          </div>
        </dl>
        {personName !== null && (
          <div className="flex flex-wrap gap-2 empty:hidden">{actions}</div>
        )}
      </div>
    </SectionCard>
  );
}
