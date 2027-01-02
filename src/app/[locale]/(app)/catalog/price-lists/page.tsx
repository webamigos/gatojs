import { getTranslations, setRequestLocale } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button-variants";
import { CheckPriceCard } from "@/features/catalog/components/check-price-card";
import { PriceListsTable } from "@/features/catalog/components/price-lists-table";
import { readPriceListFilters } from "@/features/catalog/contracts/price-list.schemas";
import { listPriceListsQuery } from "@/features/catalog/services/queries/list-price-lists-query";
import { getSettingsQuery } from "@/features/catalog/services/queries/get-settings-query";
import { Link } from "@/i18n/routing";
import { PageHeader } from "@/shared/components/page-header";
import { can } from "@/shared/lib/auth/permissions";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { calendarDayInTimeZone } from "@/shared/lib/timezone";

interface PriceListsPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function PriceListsPage({
  params,
  searchParams,
}: PriceListsPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const context = await requirePermission("catalog.view");
  const input = await searchParams;
  const [t, result, settings] = await Promise.all([
    getTranslations("catalog"),
    listPriceListsQuery(input),
    getSettingsQuery(),
  ]);
  const canEdit = can(context, "catalog.edit-prices");

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("price-lists-title")}
        actions={
          canEdit && (
            <Link href="/catalog/price-lists/new" className={buttonVariants()}>
              {t("price-lists-add")}
            </Link>
          )
        }
      />
      <PriceListsTable
        result={result}
        filters={readPriceListFilters(input)}
        canEdit={canEdit}
      />
      <CheckPriceCard
        today={calendarDayInTimeZone(new Date(), context.timezone)}
        defaultCurrency={settings.currency}
      />
    </div>
  );
}
