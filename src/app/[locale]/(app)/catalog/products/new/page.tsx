import { getTranslations, setRequestLocale } from "next-intl/server";
import { BackToList } from "@/features/catalog/components/back-to-list";
import { DictionariesNeeded } from "@/features/catalog/components/dictionaries-needed";
import { ProductForm } from "@/features/catalog/components/product-form";
import { getSettingsQuery } from "@/features/catalog/services/queries/get-settings-query";
import { listTaxRatesQuery } from "@/features/catalog/services/queries/list-tax-rates-query";
import { listUnitsQuery } from "@/features/catalog/services/queries/list-units-query";
import { PageHeader } from "@/shared/components/page-header";
import { requirePermission } from "@/shared/lib/auth/require-permission";

interface NewProductPageProps {
  params: Promise<{ locale: string }>;
}

export default async function NewProductPage({ params }: NewProductPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requirePermission("catalog.edit");
  const [t, settings, units, rates] = await Promise.all([
    getTranslations("catalog"),
    getSettingsQuery(),
    listUnitsQuery(),
    listTaxRatesQuery(),
  ]);
  const hasUnits = units.length > 0;
  const hasRates = rates.length > 0;

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <BackToList list="products" />
        <PageHeader title={t("product-new")} />
      </div>
      {hasUnits && hasRates ? (
        <ProductForm
          defaults={{
            unitId: settings.defaultUnitId,
            taxRateId: settings.defaultTaxRateId,
          }}
          units={units.map(({ id, name }) => ({ value: id, label: name }))}
          rates={rates.map(({ id, name }) => ({ value: id, label: name }))}
        />
      ) : (
        <DictionariesNeeded hasUnits={hasUnits} hasRates={hasRates} />
      )}
    </div>
  );
}
