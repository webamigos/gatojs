import { getTranslations, setRequestLocale } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button-variants";
import { ProductsTable } from "@/features/catalog/components/products-table";
import { readProductListFilters } from "@/features/catalog/contracts/product-list.schemas";
import { listProductsQuery } from "@/features/catalog/services/queries/list-products-query";
import { Link } from "@/i18n/routing";
import { PageHeader } from "@/shared/components/page-header";
import { can } from "@/shared/lib/auth/permissions";
import { requirePermission } from "@/shared/lib/auth/require-permission";

interface ProductsPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function ProductsPage({
  params,
  searchParams,
}: ProductsPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const context = await requirePermission("catalog.view");
  const input = await searchParams;
  const [t, result] = await Promise.all([
    getTranslations("catalog"),
    listProductsQuery(input),
  ]);
  const canEdit = can(context, "catalog.edit");

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("products-title")}
        actions={
          <>
            <Link
              href="/catalog/settings"
              className={buttonVariants({ variant: "outline" })}
            >
              {t("settings-title")}
            </Link>
            {canEdit && (
              <Link href="/catalog/products/new" className={buttonVariants()}>
                {t("products-add")}
              </Link>
            )}
          </>
        }
      />
      <ProductsTable
        result={result}
        filters={readProductListFilters(input)}
        canEdit={canEdit}
      />
    </div>
  );
}
