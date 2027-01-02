import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { ArchivedNotice } from "@/features/catalog/components/archived-notice";
import { BackToList } from "@/features/catalog/components/back-to-list";
import { CostsCard } from "@/features/catalog/components/costs-card";
import { ProductDetailsView } from "@/features/catalog/components/product-details";
import { ProductPrices } from "@/features/catalog/components/product-prices";
import { ProductForm } from "@/features/catalog/components/product-form";
import { archiveProductCommand } from "@/features/catalog/services/commands/archive-product-command";
import { restoreProductCommand } from "@/features/catalog/services/commands/restore-product-command";
import { getCostsQuery } from "@/features/catalog/services/queries/get-costs-query";
import { getProductQuery } from "@/features/catalog/services/queries/get-product-query";
import { listProductPricesQuery } from "@/features/catalog/services/queries/list-product-prices-query";
import { listTaxRatesQuery } from "@/features/catalog/services/queries/list-tax-rates-query";
import { listUnitsQuery } from "@/features/catalog/services/queries/list-units-query";
import { ArchiveButton } from "@/shared/components/archive/archive-button";
import { RestoreButton } from "@/shared/components/archive/restore-button";
import { PageHeader } from "@/shared/components/page-header";
import { can } from "@/shared/lib/auth/permissions";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { formatDateTime } from "@/shared/lib/timezone";

interface ProductPageProps {
  params: Promise<{ locale: string; id: string }>;
}

export default async function ProductPage({ params }: ProductPageProps) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const context = await requirePermission("catalog.view");
  const [product, units, rates, prices, costs] = await Promise.all([
    getProductQuery(id),
    listUnitsQuery(),
    listTaxRatesQuery(),
    listProductPricesQuery(id),
    can(context, "catalog.view-costs") ? getCostsQuery(id) : null,
  ]);
  if (product === null) {
    notFound();
  }
  const { name, archivedAt } = product;
  const canEdit = can(context, "catalog.edit");

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <BackToList list="products" />
        <PageHeader
          title={<span className="wrap-anywhere">{name}</span>}
          actions={
            canEdit &&
            (archivedAt === null ? (
              <ArchiveButton
                action={archiveProductCommand}
                recordId={id}
                recordLabel={name}
              />
            ) : (
              <RestoreButton
                action={restoreProductCommand}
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
      {canEdit && archivedAt === null ? (
        <ProductForm
          product={product}
          units={units.map((unit) => ({ value: unit.id, label: unit.name }))}
          rates={rates.map((rate) => ({ value: rate.id, label: rate.name }))}
        />
      ) : (
        <ProductDetailsView product={product} />
      )}
      <ProductPrices lists={prices} />
      {costs !== null && (
        <CostsCard
          costs={costs}
          canEdit={can(context, "catalog.edit-prices") && archivedAt === null}
        />
      )}
    </div>
  );
}
