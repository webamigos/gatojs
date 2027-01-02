import { getTranslations, setRequestLocale } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button-variants";
import { QuotesTable } from "@/features/quotes/components/quotes-table";
import { readQuoteListFilters } from "@/features/quotes/contracts/quote-list.schemas";
import { findCompanyOptionQuery } from "@/features/quotes/services/queries/find-company-option-query";
import { listQuotesQuery } from "@/features/quotes/services/queries/list-quotes-query";
import { listSalespeopleQuery } from "@/features/quotes/services/queries/list-salespeople-query";
import { Link } from "@/i18n/routing";
import { PageHeader } from "@/shared/components/page-header";
import { can } from "@/shared/lib/auth/permissions";
import { requirePermission } from "@/shared/lib/auth/require-permission";

interface QuotesPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function QuotesPage({
  params,
  searchParams,
}: QuotesPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const context = await requirePermission("quotes.view");
  const input = await searchParams;
  const filters = readQuoteListFilters(input);
  const [t, result, owners, company] = await Promise.all([
    getTranslations("quotes"),
    listQuotesQuery(input),
    listSalespeopleQuery(),
    filters.companyId === undefined
      ? null
      : findCompanyOptionQuery(filters.companyId),
  ]);
  const canEdit = can(context, "quotes.edit");

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("quotes-title")}
        actions={
          <>
            {can(context, "quotes.manage") && (
              <Link
                href="/quotes/settings"
                className={buttonVariants({ variant: "outline" })}
              >
                {t("settings-open")}
              </Link>
            )}
            {canEdit && (
              <Link href="/quotes/new" className={buttonVariants()}>
                {t("quotes-add")}
              </Link>
            )}
          </>
        }
      />
      <QuotesTable
        result={result}
        filters={filters}
        owners={owners}
        company={company}
        canEdit={canEdit}
      />
    </div>
  );
}
