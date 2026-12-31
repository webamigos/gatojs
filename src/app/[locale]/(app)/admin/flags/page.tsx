import { getTranslations, setRequestLocale } from "next-intl/server";
import { FlagsTable } from "@/features/feature-flags/components/flags-table";
import { getFlagsOverviewQuery } from "@/features/feature-flags/services/queries/flags-overview-query";
import type { Locale } from "@/i18n/config";
import { PageHeader } from "@/shared/components/page-header";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";

interface FlagsPageProps {
  params: Promise<{ locale: string }>;
}

export default async function FlagsPage({ params }: FlagsPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireModuleAccess("feature-flags");

  const [t, overview] = await Promise.all([
    getTranslations("feature-flags"),
    getFlagsOverviewQuery(locale as Locale),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title={t("title")} description={t("description")} />
      <FlagsTable overview={overview} />
    </div>
  );
}
