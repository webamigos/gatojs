import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { env } from "@/env";
import { BackToList } from "@/features/contacts/components/back-to-list";
import { FollowUpsCard } from "@/features/contacts/components/follow-ups-card";
import { ContactHistory } from "@/features/contacts/components/contact-history";
import { ErasePersonButton } from "@/features/contacts/components/erase-person-button";
import { PersonCompanies } from "@/features/contacts/components/person-companies";
import { PersonDetailsView } from "@/features/contacts/components/person-details";
import { PersonForm } from "@/features/contacts/components/person-form";
import { SectionCard } from "@/features/contacts/components/section-card";
import { archivePersonCommand } from "@/features/contacts/services/commands/archive-person-command";
import { restorePersonCommand } from "@/features/contacts/services/commands/restore-person-command";
import { listEntriesQuery } from "@/features/contacts/services/queries/list-entries-query";
import { getPersonQuery } from "@/features/contacts/services/queries/get-person-query";
import { getFollowUpChoicesQuery } from "@/features/contacts/services/queries/get-follow-up-choices-query";
import { listOpenFollowUpsQuery } from "@/features/contacts/services/queries/list-open-follow-ups-query";
import { ArchiveButton } from "@/shared/components/archive/archive-button";
import { RestoreButton } from "@/shared/components/archive/restore-button";
import { PageHeader } from "@/shared/components/page-header";
import { Slot } from "@/shared/components/slot";
import { can } from "@/shared/lib/auth/permissions";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { formatDateTime } from "@/shared/lib/timezone";

interface PersonPageProps {
  params: Promise<{ locale: string; id: string }>;
}

export default async function PersonPage({ params }: PersonPageProps) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const context = await requirePermission("contacts.view");
  const [t, person] = await Promise.all([
    getTranslations("contacts"),
    getPersonQuery(id),
  ]);
  if (person === null) {
    notFound();
  }
  const { archivedAt, erasedAt, companies } = person;
  const day = (moment: Date) =>
    formatDateTime(moment, { timeZone: context.timezone, locale });

  if (erasedAt !== null) {
    return (
      <div className="max-w-4xl space-y-6">
        <BackToList list="people" />
        <PageHeader title={t("person-removed")} />
        <p className="text-sm text-muted-foreground">
          {t("person-removed-on", { date: day(erasedAt) })}
        </p>
      </div>
    );
  }

  const name = person.name ?? "";
  const canArchive = can(context, "contacts.archive");
  const canChange = archivedAt === null && can(context, "contacts.edit");
  const choices = canChange ? await getFollowUpChoicesQuery() : null;
  const viewer = {
    userRole: context.userRole,
    orgRole: context.orgRole,
    memberRole: context.memberRole,
    multiOrg: env.MULTI_ORG,
  };
  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <BackToList list="people" />
        <PageHeader
          title={<span className="wrap-anywhere">{name}</span>}
          actions={
            <>
              {archivedAt === null && companies.length === 0 && (
                <Slot
                  id="contacts.customer.actions"
                  context={{ companyId: null, personId: id }}
                  viewer={viewer}
                />
              )}
              {canArchive &&
                (archivedAt === null ? (
                  <ArchiveButton
                    action={archivePersonCommand}
                    recordId={id}
                    recordLabel={name}
                  />
                ) : (
                  <RestoreButton
                    action={restorePersonCommand}
                    recordId={id}
                    recordLabel={name}
                  />
                ))}
            </>
          }
        />
      </div>
      {archivedAt !== null && (
        <p className="rounded-lg border bg-muted p-4 text-sm font-medium">
          {t("archived-on", { date: day(archivedAt) })}
        </p>
      )}
      {canChange ? (
        <PersonForm person={person} />
      ) : (
        <PersonDetailsView person={person} />
      )}
      <PersonCompanies companies={companies} />
      <FollowUpsCard
        about={{ personId: id }}
        followUps={await listOpenFollowUpsQuery({ personId: id })}
        choices={choices}
        canManage={can(context, "contacts.manage")}
      />
      <ContactHistory
        about={{ personId: id }}
        page={await listEntriesQuery({ personId: id })}
        choices={choices}
      />
      <Slot
        id="contacts.person.sections"
        context={{ personId: id }}
        viewer={viewer}
      />
      {can(context, "contacts.erase") && (
        <SectionCard title={t("section-erase")}>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {t("erase-description")}{" "}
              {t("erase-entries", { count: person.entryCount })}{" "}
              {t("erase-follow-ups")}
            </p>
            <ErasePersonButton
              personId={id}
              entryCount={person.entryCount}
              nameToType={person.lastName ?? person.firstName ?? ""}
            />
          </div>
        </SectionCard>
      )}
    </div>
  );
}
