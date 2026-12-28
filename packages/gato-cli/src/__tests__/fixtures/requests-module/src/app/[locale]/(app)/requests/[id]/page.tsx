import { ArrowLeft } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { ArchiveRequestButton } from "@/features/requests/components/archive-request-button";
import { ArchivedNotice } from "@/features/requests/components/archived-notice";
import { EditRequestForm } from "@/features/requests/components/edit-request-form";
import { RequestSummary } from "@/features/requests/components/request-summary";
import { requestWorkflow } from "@/features/requests/request-workflow";
import { restoreRequestCommand } from "@/features/requests/services/commands/restore-request-command";
import { transitionRequestCommand } from "@/features/requests/services/commands/transition-request-command";
import { countOpenItems } from "@/features/requests/services/open-items";
import { getRequestQuery } from "@/features/requests/services/queries/get-request-query";
import { StatusBadge } from "@/features/workflows/components/status-badge";
import { StatusHistory } from "@/features/workflows/components/status-history";
import { TransitionActions } from "@/features/workflows/components/transition-actions";
import {
  approvalProgress,
  availableTransitions,
  getStatusViews,
  loadApprovals,
  statusView,
} from "@/features/workflows/server";
import { Link } from "@/i18n/routing";
import { RestoreButton } from "@/shared/components/archive/restore-button";
import { PageHeader } from "@/shared/components/page-header";
import { can } from "@/shared/lib/auth/permissions";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { formatDateTime } from "@/shared/lib/timezone";

interface RequestPageProps {
  params: Promise<{ locale: string; id: string }>;
}

export default async function RequestPage({ params }: RequestPageProps) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const context = await requireModuleAccess("requests");
  const request = await getRequestQuery(id);
  if (request === null) {
    notFound();
  }

  const { archivedAt } = request;
  const canArchive = can(context, "requests.archive");
  const approvals = await loadApprovals(requestWorkflow, context, [request]);
  const [t, views, progress, transitions, openItems] = await Promise.all([
    getTranslations("requests"),
    getStatusViews(requestWorkflow),
    approvalProgress(requestWorkflow, context, request, approvals),
    availableTransitions(requestWorkflow, context, request, approvals),
    countOpenItems(context, [request.id]),
  ]);

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <Link
          href="/requests"
          className="inline-flex items-center gap-1 rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t("title")}
        </Link>
        <PageHeader
          title={<span className="wrap-anywhere">{request.title}</span>}
          description={request.number}
          actions={
            <>
              <span className="text-sm whitespace-nowrap tabular-nums">
                {t("current-amount", { amount: request.amount })}
              </span>
              <StatusBadge
                view={statusView(views, request.status)}
                note={progress?.label}
              />
              {archivedAt === null && (
                <TransitionActions
                  action={transitionRequestCommand}
                  recordId={request.id}
                  recordLabel={request.number}
                  status={request.status}
                  transitions={transitions}
                  summary={
                    <RequestSummary
                      title={request.title}
                      amount={request.amount}
                    />
                  }
                />
              )}
              {canArchive && archivedAt === null && (
                <ArchiveRequestButton
                  requestId={request.id}
                  number={request.number}
                  openItems={openItems.get(request.id) ?? 0}
                />
              )}
              {canArchive && archivedAt !== null && (
                <RestoreButton
                  action={restoreRequestCommand}
                  recordId={request.id}
                  recordLabel={request.number}
                />
              )}
            </>
          }
        />
      </div>
      {archivedAt === null ? (
        <EditRequestForm
          request={{
            id: request.id,
            title: request.title,
            amount: request.amount,
            version: recordVersion(request.updatedAt),
          }}
        />
      ) : (
        <ArchivedNotice
          archivedOn={formatDateTime(archivedAt, {
            timeZone: context.timezone,
            locale,
          })}
          reason={request.archiveReason}
        />
      )}
      <section aria-labelledby="request-history" className="space-y-2">
        <h2 id="request-history" className="text-lg font-semibold">
          {t("history")}
        </h2>
        <StatusHistory workflow={requestWorkflow} recordId={request.id} />
      </section>
    </div>
  );
}
