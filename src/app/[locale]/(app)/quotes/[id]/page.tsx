import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { buttonVariants } from "@/components/ui/button-variants";
import { ArchivedNotice } from "@/features/quotes/components/archived-notice";
import { BackToQuotes } from "@/features/quotes/components/back-to-quotes";
import { QuoteDetailsView } from "@/features/quotes/components/quote-details";
import { StatusBadge } from "@/features/quotes/components/status-badge";
import { isOpen } from "@/features/quotes/contracts/quote-status";
import { archiveQuoteCommand } from "@/features/quotes/services/commands/archive-quote-command";
import { restoreQuoteCommand } from "@/features/quotes/services/commands/restore-quote-command";
import { getQuoteQuery } from "@/features/quotes/services/queries/get-quote-query";
import { Link } from "@/i18n/routing";
import { ArchiveButton } from "@/shared/components/archive/archive-button";
import { RestoreButton } from "@/shared/components/archive/restore-button";
import { PageHeader } from "@/shared/components/page-header";
import { can } from "@/shared/lib/auth/permissions";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { formatDateTime } from "@/shared/lib/timezone";

interface QuotePageProps {
  params: Promise<{ locale: string; id: string }>;
}

export default async function QuotePage({ params }: QuotePageProps) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const context = await requirePermission("quotes.view");
  const [t, quote] = await Promise.all([
    getTranslations("quotes"),
    getQuoteQuery(id),
  ]);
  if (quote === null) {
    notFound();
  }
  const { number, archivedAt, current } = quote;
  const canEdit = can(context, "quotes.edit");
  const isActive = canEdit && archivedAt === null;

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
      <QuoteDetailsView quote={quote} />
    </div>
  );
}
