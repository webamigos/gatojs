import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { getAdminUserOrNull } from "@/shared/lib/auth/helpers";
import { isGlobalAdmin } from "@/shared/lib/auth/roles";
import { PageHeader } from "@/shared/components/page-header";
import { AccountAuditLogView } from "@/features/audit-logs/components/account-audit-log-view";
import { AuditLogTabs } from "@/features/audit-logs/components/audit-log-tabs";
import { AuditLogView } from "@/features/audit-logs/components/audit-log-view";
import { accountAuditLogFiltersSchema } from "@/features/audit-logs/contracts/account-audit-log.schemas";
import { auditLogFiltersSchema } from "@/features/audit-logs/contracts/audit-log.schemas";
import { listAccountAuditLogsQuery } from "@/features/audit-logs/services/queries/account-audit-log-queries";
import {
  listAuditLogActorsQuery,
  listAuditLogsQuery,
} from "@/features/audit-logs/services/queries/audit-log-queries";

interface AuditLogPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AuditLogPage({
  params,
  searchParams,
}: AuditLogPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const context = await requireModuleAccess("audit-logs");

  const rawFilters = await searchParams;
  const t = await getTranslations("audit-logs");
  const canReadAccounts =
    isGlobalAdmin(context.userRole) && (await getAdminUserOrNull()) !== null;

  const accountFilters = accountAuditLogFiltersSchema.parse(rawFilters);
  const accountResult =
    canReadAccounts && accountFilters.tab === "accounts"
      ? await listAccountAuditLogsQuery(rawFilters)
      : null;

  if (accountResult !== null) {
    return (
      <div className="space-y-4">
        <PageHeader
          title={t("title")}
          description={t("accounts-description")}
        />
        <AuditLogTabs active="accounts" />
        <AccountAuditLogView result={accountResult} filters={accountFilters} />
      </div>
    );
  }

  const [result, actors] = await Promise.all([
    listAuditLogsQuery(rawFilters),
    listAuditLogActorsQuery(),
  ]);

  return (
    <div className="space-y-4">
      <PageHeader title={t("title")} description={t("description")} />
      {canReadAccounts && <AuditLogTabs active="organization" />}
      <AuditLogView
        result={result}
        filters={auditLogFiltersSchema.parse(rawFilters)}
        actors={actors}
      />
    </div>
  );
}
