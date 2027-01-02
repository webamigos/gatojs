import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { buttonVariants } from "@/components/ui/button-variants";
import { ArchivedNotice } from "@/features/catalog/components/archived-notice";
import { BackToList } from "@/features/catalog/components/back-to-list";
import { PriceListSummary } from "@/features/catalog/components/price-list-summary";
import { PricesCard } from "@/features/catalog/components/prices-card";
import { readPriceFilters } from "@/features/catalog/contracts/price-list.schemas";
import { archivePriceListCommand } from "@/features/catalog/services/commands/archive-price-list-command";
import { restorePriceListCommand } from "@/features/catalog/services/commands/restore-price-list-command";
import { getPriceListQuery } from "@/features/catalog/services/queries/get-price-list-query";
import { listPricesQuery } from "@/features/catalog/services/queries/list-prices-query";
import { Link } from "@/i18n/routing";
import { ArchiveButton } from "@/shared/components/archive/archive-button";
import { RestoreButton } from "@/shared/components/archive/restore-button";
import { PageHeader } from "@/shared/components/page-header";
import { can } from "@/shared/lib/auth/permissions";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { formatDateTime } from "@/shared/lib/timezone";

interface PriceListPageProps {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function PriceListPage({
  params,
  searchParams,
}: PriceListPageProps) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const context = await requirePermission("catalog.view");
  const input = await searchParams;
  const [t, list] = await Promise.all([
    getTranslations("catalog"),
    getPriceListQuery(id),
  ]);
  if (list === null) {
    notFound();
  }
  const { name, archivedAt } = list;
  const canEdit = can(context, "catalog.edit-prices");

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <BackToList list="price-lists" />
        <PageHeader
          title={<span className="wrap-anywhere">{name}</span>}
          actions={
            canEdit &&
            (archivedAt === null ? (
              <>
                <Link
                  href={`/catalog/price-lists/${id}/edit`}
                  className={buttonVariants({ variant: "outline" })}
                >
                  {t("change")}
                </Link>
                <ArchiveButton
                  action={archivePriceListCommand}
                  recordId={id}
                  recordLabel={name}
                  description={t("price-list-archive-effect")}
                />
              </>
            ) : (
              <RestoreButton
                action={restorePriceListCommand}
                recordId={id}
                recordLabel={name}
              />
            ))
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
      <PriceListSummary list={list} />
      <PricesCard
        list={list}
        result={await listPricesQuery(id, input)}
        filters={readPriceFilters(input)}
        canEdit={canEdit && archivedAt === null}
      />
    </div>
  );
}
