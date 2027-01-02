import { getTranslations, setRequestLocale } from "next-intl/server";
import { BackToList } from "@/features/catalog/components/back-to-list";
import { SettingsForm } from "@/features/catalog/components/settings-form";
import { TaxRatesCard } from "@/features/catalog/components/tax-rates-card";
import { UnitsCard } from "@/features/catalog/components/units-card";
import { getSettingsQuery } from "@/features/catalog/services/queries/get-settings-query";
import { listTaxRatesQuery } from "@/features/catalog/services/queries/list-tax-rates-query";
import { listUnitsQuery } from "@/features/catalog/services/queries/list-units-query";
import { PageHeader } from "@/shared/components/page-header";
import { can } from "@/shared/lib/auth/permissions";
import { requirePermission } from "@/shared/lib/auth/require-permission";

interface CatalogSettingsPageProps {
  params: Promise<{ locale: string }>;
}

export default async function CatalogSettingsPage({
  params,
}: CatalogSettingsPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const context = await requirePermission("catalog.view");
  const [t, settings, units, rates] = await Promise.all([
    getTranslations("catalog"),
    getSettingsQuery(),
    listUnitsQuery(),
    listTaxRatesQuery(),
  ]);
  const canEdit = can(context, "catalog.edit");

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <BackToList list="products" />
        <PageHeader title={t("settings-title")} />
      </div>
      {can(context, "catalog.edit-prices") && (
        <SettingsForm
          settings={settings}
          units={units.map(({ id, name }) => ({ value: id, label: name }))}
          rates={rates.map(({ id, name }) => ({ value: id, label: name }))}
        />
      )}
      <UnitsCard units={units} canEdit={canEdit} />
      <TaxRatesCard rates={rates} canEdit={canEdit} />
    </div>
  );
}
