import { getTranslations, setRequestLocale } from "next-intl/server";
import { env } from "@/env";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { isGlobalAdmin } from "@/shared/lib/auth/roles";
import { PageHeader } from "@/shared/components/page-header";
import { Slot } from "@/shared/components/slot";
import { AccountAuditLogView } from "@/features/audit-logs/components/account-audit-log-view";
import { AuditLogTabs } from "@/features/audit-logs/components/audit-log-tabs";
import { AuditLogView } from "@/features/audit-logs/components/audit-log-view";
import { accountAuditLogFiltersSchema } from "@/features/audit-logs/contracts/account-audit-log.schemas";
import { auditLogFiltersSchema } from "@/features/audit-logs/contracts/audit-log.schemas";
import { listAccountAuditLogsQuery } from "@/features/audit-logs/services/queries/account-audit-log-queries";
import { findAuditLogActorQuery } from "@/features/audit-logs/services/queries/audit-log-actor-queries";
import { listAuditLogsQuery } from "@/features/audit-logs/services/queries/audit-log-queries";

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
  const canReadAccounts = isGlobalAdmin(context.userRole);

  const accountFilters = accountAuditLogFiltersSchema.parse(rawFilters);
  const accountResult =
    canReadAccounts && accountFilters.tab === "accounts"
      ? await listAccountAuditLogsQuery(rawFilters, context.timezone)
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

  const filters = auditLogFiltersSchema.parse(rawFilters);
  const [result, selectedActor] = await Promise.all([
    listAuditLogsQuery(rawFilters),
    findAuditLogActorQuery(filters.userId),
  ]);

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <Slot
            id="app.list.actions"
            context={{ list: "audit-logs.entries" }}
            viewer={{
              userRole: context.userRole,
              orgRole: context.orgRole,
              multiOrg: env.MULTI_ORG,
            }}
          />
        }
      />
      {canReadAccounts && <AuditLogTabs active="organization" />}
      <AuditLogView
        result={result}
        filters={filters}
        selectedActor={selectedActor}
      />
    </div>
  );
}
