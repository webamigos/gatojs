import { getTranslations, setRequestLocale } from "next-intl/server";
import { BackToList } from "@/features/catalog/components/back-to-list";
import { PriceListForm } from "@/features/catalog/components/price-list-form";
import { getSettingsQuery } from "@/features/catalog/services/queries/get-settings-query";
import { listCustomerGroupsQuery } from "@/features/catalog/services/queries/list-customer-groups-query";
import { PageHeader } from "@/shared/components/page-header";
import { requirePermission } from "@/shared/lib/auth/require-permission";

interface NewPriceListPageProps {
  params: Promise<{ locale: string }>;
}

export default async function NewPriceListPage({
  params,
}: NewPriceListPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requirePermission("catalog.edit-prices");
  const [t, settings, groups] = await Promise.all([
    getTranslations("catalog"),
    getSettingsQuery(),
    listCustomerGroupsQuery(),
  ]);

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <BackToList list="price-lists" />
        <PageHeader title={t("price-list-new")} />
      </div>
      <PriceListForm groups={groups} defaultCurrency={settings.currency} />
    </div>
  );
}
