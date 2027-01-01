import { getTranslations, setRequestLocale } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button-variants";
import { CompaniesTable } from "@/features/contacts/components/companies-table";
import { readCompanyListFilters } from "@/features/contacts/contracts/company-list.schemas";
import { listCompaniesQuery } from "@/features/contacts/services/queries/list-companies-query";
import { listGroupOptionsQuery } from "@/features/contacts/services/queries/list-group-options-query";
import { listOwnersQuery } from "@/features/contacts/services/queries/list-owners-query";
import { Link } from "@/i18n/routing";
import { PageHeader } from "@/shared/components/page-header";
import { can } from "@/shared/lib/auth/permissions";
import { requirePermission } from "@/shared/lib/auth/require-permission";

interface CompaniesPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function CompaniesPage({
  params,
  searchParams,
}: CompaniesPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const context = await requirePermission("contacts.view");
  const input = await searchParams;
  const [t, result, owners, groups] = await Promise.all([
    getTranslations("contacts"),
    listCompaniesQuery(input),
    listOwnersQuery(),
    listGroupOptionsQuery(),
  ]);
  const canEdit = can(context, "contacts.edit");

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("companies-title")}
        actions={
          <>
            <Link
              href="/contacts/groups"
              className={buttonVariants({ variant: "outline" })}
            >
              {t("groups-title")}
            </Link>
            {canEdit && (
              <Link href="/contacts/companies/new" className={buttonVariants()}>
                {t("companies-add")}
              </Link>
            )}
          </>
        }
      />
      <CompaniesTable
        result={result}
        filters={readCompanyListFilters(input)}
        owners={owners}
        groups={groups}
        canEdit={canEdit}
        canArchive={can(context, "contacts.archive")}
      />
    </div>
  );
}
