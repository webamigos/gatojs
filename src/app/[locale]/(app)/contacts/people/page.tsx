import { getTranslations, setRequestLocale } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button-variants";
import { PeopleTable } from "@/features/contacts/components/people-table";
import { readPersonListFilters } from "@/features/contacts/contracts/person-list.schemas";
import { listPeopleQuery } from "@/features/contacts/services/queries/list-people-query";
import { Link } from "@/i18n/routing";
import { PageHeader } from "@/shared/components/page-header";
import { can } from "@/shared/lib/auth/permissions";
import { requirePermission } from "@/shared/lib/auth/require-permission";

interface PeoplePageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function PeoplePage({
  params,
  searchParams,
}: PeoplePageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const context = await requirePermission("contacts.view");
  const input = await searchParams;
  const [t, result] = await Promise.all([
    getTranslations("contacts"),
    listPeopleQuery(input),
  ]);
  const canEdit = can(context, "contacts.edit");

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("people-title")}
        actions={
          canEdit && (
            <Link href="/contacts/people/new" className={buttonVariants()}>
              {t("people-add")}
            </Link>
          )
        }
      />
      <PeopleTable
        result={result}
        filters={readPersonListFilters(input)}
        canEdit={canEdit}
        canArchive={can(context, "contacts.archive")}
      />
    </div>
  );
}
