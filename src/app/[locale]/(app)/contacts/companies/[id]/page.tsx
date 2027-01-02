import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { env } from "@/env";
import { ArchivedCompanyNotice } from "@/features/contacts/components/archived-company-notice";
import { BackToList } from "@/features/contacts/components/back-to-list";
import { CompanyDetailsView } from "@/features/contacts/components/company-details";
import { CompanyPeople } from "@/features/contacts/components/company-people";
import { FollowUpsCard } from "@/features/contacts/components/follow-ups-card";
import { ContactHistory } from "@/features/contacts/components/contact-history";
import { CompanyForm } from "@/features/contacts/components/company-form";
import { archiveCompanyCommand } from "@/features/contacts/services/commands/archive-company-command";
import { restoreCompanyCommand } from "@/features/contacts/services/commands/restore-company-command";
import { getCompanyQuery } from "@/features/contacts/services/queries/get-company-query";
import { listCompanyPeopleQuery } from "@/features/contacts/services/queries/list-company-people-query";
import { listEntriesQuery } from "@/features/contacts/services/queries/list-entries-query";
import { listGroupOptionsQuery } from "@/features/contacts/services/queries/list-group-options-query";
import { listOwnersQuery } from "@/features/contacts/services/queries/list-owners-query";
import { getFollowUpChoicesQuery } from "@/features/contacts/services/queries/get-follow-up-choices-query";
import { listOpenFollowUpsQuery } from "@/features/contacts/services/queries/list-open-follow-ups-query";
import { ArchiveButton } from "@/shared/components/archive/archive-button";
import { RestoreButton } from "@/shared/components/archive/restore-button";
import { PageHeader } from "@/shared/components/page-header";
import { Slot } from "@/shared/components/slot";
import { can } from "@/shared/lib/auth/permissions";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { formatDateTime } from "@/shared/lib/timezone";

interface CompanyPageProps {
  params: Promise<{ locale: string; id: string }>;
}

export default async function CompanyPage({ params }: CompanyPageProps) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const context = await requirePermission("contacts.view");
  const company = await getCompanyQuery(id);
  if (company === null) {
    notFound();
  }
  const { name, archivedAt, duplicateOf } = company;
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
        <BackToList list="companies" />
        <PageHeader
          title={<span className="wrap-anywhere">{name}</span>}
          actions={
            <>
              {archivedAt === null && (
                <Slot
                  id="contacts.customer.actions"
                  context={{ companyId: id, personId: null }}
                  viewer={viewer}
                />
              )}
              {canArchive &&
                (archivedAt === null ? (
                  <ArchiveButton
                    action={archiveCompanyCommand}
                    recordId={id}
                    recordLabel={name}
                  />
                ) : (
                  <RestoreButton
                    action={restoreCompanyCommand}
                    recordId={id}
                    recordLabel={name}
                  />
                ))}
            </>
          }
        />
      </div>
      {archivedAt !== null && (
        <ArchivedCompanyNotice
          archivedOn={formatDateTime(archivedAt, {
            timeZone: context.timezone,
            locale,
          })}
          duplicateOf={duplicateOf}
        />
      )}
      {canChange ? (
        <CompanyForm
          company={company}
          owners={await listOwnersQuery()}
          groups={await listGroupOptionsQuery()}
        />
      ) : (
        <CompanyDetailsView company={company} />
      )}
      <CompanyPeople
        companyId={id}
        people={await listCompanyPeopleQuery(id)}
        canEdit={canChange}
      />
      <FollowUpsCard
        about={{ companyId: id }}
        followUps={await listOpenFollowUpsQuery({ companyId: id })}
        choices={choices}
        canManage={can(context, "contacts.manage")}
      />
      <ContactHistory
        about={{ companyId: id }}
        page={await listEntriesQuery({ companyId: id })}
        choices={choices}
      />
      <Slot
        id="contacts.company.sections"
        context={{ companyId: id }}
        viewer={viewer}
      />
    </div>
  );
}
