import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { buttonVariants } from "@/components/ui/button-variants";
import { AnswerCard } from "@/features/quotes/components/answer-card";
import { ApprovalCard } from "@/features/quotes/components/approval-card";
import { ArchivedNotice } from "@/features/quotes/components/archived-notice";
import { BackToQuotes } from "@/features/quotes/components/back-to-quotes";
import { MarginsCard } from "@/features/quotes/components/margins-card";
import { QuoteDetailsView } from "@/features/quotes/components/quote-details";
import { RecordAnswerCard } from "@/features/quotes/components/record-answer-card";
import { SectionCard } from "@/features/quotes/components/section-card";
import { SendingCard } from "@/features/quotes/components/sending-card";
import { StatusBadge } from "@/features/quotes/components/status-badge";
import { StatusMenu } from "@/features/quotes/components/status-menu";
import { isOpen } from "@/features/quotes/contracts/quote-status";
import { QUOTE_TARGET } from "@/features/quotes/contracts/shared-quote";
import { quoteWorkflow } from "@/features/quotes/quote-workflow";
import { archiveQuoteCommand } from "@/features/quotes/services/commands/archive-quote-command";
import { restoreQuoteCommand } from "@/features/quotes/services/commands/restore-quote-command";
import { getAnswerQuery } from "@/features/quotes/services/queries/get-answer-query";
import { getMarginsQuery } from "@/features/quotes/services/queries/get-margins-query";
import { getQuoteQuery } from "@/features/quotes/services/queries/get-quote-query";
import { getStatusChangesQuery } from "@/features/quotes/services/queries/get-status-changes-query";
import { ShareLinkList } from "@/features/share-links/components/share-link-list";
import { StatusHistory } from "@/features/workflows/components/status-history";
import { Link } from "@/i18n/routing";
import { ArchiveButton } from "@/shared/components/archive/archive-button";
import { RestoreButton } from "@/shared/components/archive/restore-button";
import { PageHeader } from "@/shared/components/page-header";
import { can } from "@/shared/lib/auth/permissions";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { calendarDayInTimeZone, formatDateTime } from "@/shared/lib/timezone";

interface QuotePageProps {
  params: Promise<{ locale: string; id: string }>;
}

export default async function QuotePage({ params }: QuotePageProps) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const context = await requirePermission("quotes.view");
  const [t, quote, transitions, answer, margins] = await Promise.all([
    getTranslations("quotes"),
    getQuoteQuery(id),
    getStatusChangesQuery(id),
    getAnswerQuery(id),
    can(context, "catalog.view-costs") ? getMarginsQuery(id) : null,
  ]);
  if (quote === null) {
    notFound();
  }
  const { number, archivedAt, current } = quote;
  const canEdit = can(context, "quotes.edit");
  const isApprovalShown =
    current.approvalReasons.length > 0 &&
    (current.status === "draft" || current.status === "pending_approval");
  const isActive = canEdit && archivedAt === null;
  const isSendingShown =
    can(context, "quotes.send") &&
    archivedAt === null &&
    (current.status === "approved" || current.status === "sent");

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <BackToQuotes />
        <PageHeader
          title={
            <span className="flex flex-wrap items-center gap-3">
              {t("quote-title", { number })}
              <StatusBadge status={current.status} />
            </span>
          }
          actions={
            <>
              <StatusMenu quote={quote} transitions={transitions} />
              {isActive && current.status === "draft" && (
                <Link
                  href={`/quotes/${id}/edit`}
                  className={buttonVariants({ variant: "outline" })}
                >
                  {t("change")}
                </Link>
              )}
              {isActive && !isOpen(current.status) && (
                <ArchiveButton
                  action={archiveQuoteCommand}
                  recordId={id}
                  recordLabel={number}
                />
              )}
              {canEdit && archivedAt !== null && (
                <RestoreButton
                  action={restoreQuoteCommand}
                  recordId={id}
                  recordLabel={number}
                />
              )}
            </>
          }
        />
      </div>
      {archivedAt !== null && (
        <ArchivedNotice
          archivedOn={formatDateTime(archivedAt, {
            timeZone: context.timezone,
            locale,
          })}
        />
      )}
      {isApprovalShown && <ApprovalCard reasons={current.approvalReasons} />}
      {answer !== null && <AnswerCard answer={answer} />}
      {isSendingShown && (
        <SendingCard
          number={number}
          versionId={current.id}
          version={current.version}
          isSent={current.status === "sent"}
        />
      )}
      {isSendingShown && current.status === "sent" && (
        <RecordAnswerCard
          versionId={current.id}
          today={calendarDayInTimeZone(new Date(), context.timezone)}
        />
      )}
      {quote.wasSent && (
        <ShareLinkList target={QUOTE_TARGET} targetId={current.id} />
      )}
      <QuoteDetailsView quote={quote} />
      {margins !== null && (
        <MarginsCard
          items={current.items}
          margins={margins}
          currency={quote.currency}
        />
      )}
      <SectionCard title={t("section-history")}>
        <StatusHistory workflow={quoteWorkflow} recordId={current.id} />
      </SectionCard>
    </div>
  );
}
