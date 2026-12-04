import { getTranslations, setRequestLocale } from "next-intl/server";
import { JobsAdminView } from "@/features/jobs/components/jobs-admin-view";
import { getJobsOverviewQuery } from "@/features/jobs/services/queries/jobs-overview-query";
import { PageHeader } from "@/shared/components/page-header";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";

interface JobsAdminPageProps {
  params: Promise<{ locale: string }>;
}

export default async function JobsAdminPage({ params }: JobsAdminPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireModuleAccess("jobs");

  const [t, overview] = await Promise.all([
    getTranslations("jobs"),
    getJobsOverviewQuery(),
  ]);

  return (
    <div className="space-y-4">
      <PageHeader title={t("title")} description={t("description")} />
      <JobsAdminView overview={overview} />
    </div>
  );
}
