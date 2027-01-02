import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { BackToInquiries } from "@/features/inquiries/components/back-to-inquiries";
import { InquiryDetailsView } from "@/features/inquiries/components/inquiry-details";
import { SectionCard } from "@/features/inquiries/components/section-card";
import { StatusBadge } from "@/features/inquiries/components/status-badge";
import { StatusMenu } from "@/features/inquiries/components/status-menu";
import { WorkCard } from "@/features/inquiries/components/work-card";
import { inquiryWorkflow } from "@/features/inquiries/inquiry-workflow";
import { getInquiryQuery } from "@/features/inquiries/services/queries/get-inquiry-query";
import { getStatusChangesQuery } from "@/features/inquiries/services/queries/get-status-changes-query";
import { listMembersQuery } from "@/features/inquiries/services/queries/list-members-query";
import { StatusHistory } from "@/features/workflows/components/status-history";
import { PageHeader } from "@/shared/components/page-header";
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
  const { timezone: timeZone } = context;

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <BackToInquiries />
        <PageHeader
          title={
            <span className="flex flex-wrap items-center gap-3">
              <span className="wrap-anywhere">{inquiry.sender}</span>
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
      <WorkCard inquiry={inquiry} members={members} />
      <SectionCard title={t("section-history")}>
        <StatusHistory workflow={inquiryWorkflow} recordId={id} />
      </SectionCard>
    </div>
  );
}
