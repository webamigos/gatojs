import { getTranslations, setRequestLocale } from "next-intl/server";
import { previewNextNumber } from "@/features/numbering/api";
import { CreateRequestForm } from "@/features/requests/components/create-request-form";
import { RequestsTable } from "@/features/requests/components/requests-table";
import { readRequestListFilters } from "@/features/requests/contracts/request-list.schemas";
import { requestNumbers } from "@/features/requests/request-numbers";
import { listRequestsQuery } from "@/features/requests/services/queries/list-requests-query";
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
  const input = await searchParams;

  const [t, result, next] = await Promise.all([
    getTranslations("requests"),
    listRequestsQuery(input),
    previewNextNumber(context, requestNumbers),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title={t("title")} />
      <CreateRequestForm
        nextNumber={next.number}
        canSetNumber={can(context, "requests.set-number")}
      />
      <RequestsTable result={result} filters={readRequestListFilters(input)} />
    </div>
  );
}
