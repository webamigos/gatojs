import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { env } from "@/env";
import { BackToInquiries } from "@/features/inquiries/components/back-to-inquiries";
import { ContactCard } from "@/features/inquiries/components/contact-card";
import { InquiryDetailsView } from "@/features/inquiries/components/inquiry-details";
import { SectionCard } from "@/features/inquiries/components/section-card";
import { StatusBadge } from "@/features/inquiries/components/status-badge";
import { StatusMenu } from "@/features/inquiries/components/status-menu";
import { WorkCard } from "@/features/inquiries/components/work-card";
import { inquiryWorkflow } from "@/features/inquiries/inquiry-workflow";
import { getInquiryQuery } from "@/features/inquiries/services/queries/get-inquiry-query";
import { getStatusChangesQuery } from "@/features/inquiries/services/queries/get-status-changes-query";
import { listContactMatchesQuery } from "@/features/inquiries/services/queries/list-contact-matches-query";
import { listMembersQuery } from "@/features/inquiries/services/queries/list-members-query";
import { StatusHistory } from "@/features/workflows/components/status-history";
import { PageHeader } from "@/shared/components/page-header";
import { Slot } from "@/shared/components/slot";
import { can } from "@/shared/lib/auth/permissions";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { formatDateTime } from "@/shared/lib/timezone";

interface InquiryPageProps {
  params: Promise<{ locale: string; id: string }>;
}

export default async function InquiryPage({ params }: InquiryPageProps) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const context = await requirePermission("inquiries.view");
  const [t, inquiry, transitions, members] = await Promise.all([
    getTranslations("inquiries"),
    getInquiryQuery(id),
    getStatusChangesQuery(id),
    can(context, "inquiries.edit") ? listMembersQuery() : null,
  ]);
  if (inquiry === null) {
    notFound();
  }
  const { timezone: timeZone, userRole, orgRole, memberRole } = context;
  const { contact, email } = inquiry;
  const canLink =
    can(context, "inquiries.edit") && can(context, "contacts.edit");
  const matches =
    canLink && contact === null && email !== null
      ? await listContactMatchesQuery(email)
      : null;

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <BackToInquiries />
        <PageHeader
          title={
            <span className="flex flex-wrap items-center gap-3">
              <span className="wrap-anywhere">
                {inquiry.sender ?? t("sender-erased")}
              </span>
              <StatusBadge status={inquiry.status} />
            </span>
          }
          actions={<StatusMenu inquiry={inquiry} transitions={transitions} />}
        />
      </div>
      <InquiryDetailsView
        inquiry={inquiry}
        receivedAt={formatDateTime(inquiry.createdAt, { timeZone, locale })}
      />
      <ContactCard
        inquiry={inquiry}
        matches={matches}
        canOpenContacts={can(context, "contacts.view")}
        actions={
          contact && (
            <Slot
              id="contacts.customer.actions"
              context={{
                personId: contact.personId,
                companyId: contact.company?.id ?? null,
              }}
              viewer={{
                userRole,
                orgRole,
                memberRole,
                multiOrg: env.MULTI_ORG,
              }}
            />
          )
        }
      />
      <WorkCard inquiry={inquiry} members={members} />
      <SectionCard title={t("section-history")}>
        <StatusHistory workflow={inquiryWorkflow} recordId={id} />
      </SectionCard>
    </div>
  );
}
