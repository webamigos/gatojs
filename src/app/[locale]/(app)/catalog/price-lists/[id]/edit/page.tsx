import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { BackToList } from "@/features/catalog/components/back-to-list";
import { PriceListForm } from "@/features/catalog/components/price-list-form";
import { getPriceListQuery } from "@/features/catalog/services/queries/get-price-list-query";
import { listCustomerGroupsQuery } from "@/features/catalog/services/queries/list-customer-groups-query";
import { PageHeader } from "@/shared/components/page-header";
import { requirePermission } from "@/shared/lib/auth/require-permission";

interface EditPriceListPageProps {
  params: Promise<{ locale: string; id: string }>;
}

export default async function EditPriceListPage({
  params,
}: EditPriceListPageProps) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  await requirePermission("catalog.edit-prices");
  const [t, list, groups] = await Promise.all([
    getTranslations("catalog"),
    getPriceListQuery(id),
    listCustomerGroupsQuery(),
  ]);
  if (list === null || list.archivedAt !== null) {
    notFound();
  }

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <BackToList list="price-lists" />
        <PageHeader title={t("price-list-change")} />
      </div>
      <PriceListForm list={list} groups={groups} />
    </div>
  );
}
