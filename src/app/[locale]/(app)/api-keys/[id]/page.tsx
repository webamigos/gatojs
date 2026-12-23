import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { env } from "@/env";
import { ApiKeyActivity } from "@/features/api-keys/components/api-key-activity";
import { outcomeFilterSchema } from "@/features/api-keys/contracts/call-log.schemas";
import type { ApiKeyCallPage } from "@/features/api-keys/contracts/call-log.types";
import { defaultPolicy } from "@/features/api-keys/services/api-limits";
import {
  getApiKeyActivityQuery,
  listApiKeyCallsQuery,
} from "@/features/api-keys/services/queries/call-log-queries";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";

interface ApiKeyActivityPageProps {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ outcome?: string | string[] }>;
}

export default async function ApiKeyActivityPage({
  params,
  searchParams,
}: ApiKeyActivityPageProps) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  await requireModuleAccess("api-keys");

  const key = await getApiKeyActivityQuery(id);
  if (key === null) {
    notFound();
  }
  const outcome = outcomeFilterSchema.parse((await searchParams).outcome);
  const calls = await listApiKeyCallsQuery({ apiKeyId: id, outcome });

  async function loadOlder(cursor: unknown): Promise<ApiKeyCallPage> {
    "use server";
    return listApiKeyCallsQuery({ apiKeyId: id, outcome, cursor });
  }

  return (
    <ApiKeyActivity
      name={key.name}
      calls={calls}
      outcome={outcome}
      limit={defaultPolicy().max}
      retentionDays={env.CALL_LOG_RETENTION_DAYS}
      loadOlder={loadOlder}
    />
  );
}
