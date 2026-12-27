import { getTranslations, setRequestLocale } from "next-intl/server";
import { CreateRequestForm } from "@/features/requests/components/create-request-form";
import { RequestsTable } from "@/features/requests/components/requests-table";
import { readRequestListFilters } from "@/features/requests/contracts/request-list.schemas";
import { previewRequestNumber } from "@/features/requests/services/preview-request-number";
import { listRequestsQuery } from "@/features/requests/services/queries/list-requests-query";
import { requestRows } from "@/features/requests/services/request-rows";
import { PageHeader } from "@/shared/components/page-header";
import { can } from "@/shared/lib/auth/permissions";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";

interface RequestsPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function RequestsPage({
  params,
  searchParams,
}: RequestsPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const context = await requireModuleAccess("requests");
  const canSetNumber = can(context, "requests.set-number");
  const input = await searchParams;

  const [t, result, nextNumber] = await Promise.all([
    getTranslations("requests"),
    listRequestsQuery(input),
    canSetNumber ? previewRequestNumber(context) : null,
  ]);

  const items = await requestRows(context, result.items);

  return (
    <div className="space-y-6">
      <PageHeader title={t("title")} />
      <CreateRequestForm nextNumber={nextNumber} canSetNumber={canSetNumber} />
      <RequestsTable
        result={{ ...result, items }}
        filters={readRequestListFilters(input)}
        canArchive={can(context, "requests.archive")}
      />
    </div>
  );
}
