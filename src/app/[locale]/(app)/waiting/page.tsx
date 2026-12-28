import { getTranslations, setRequestLocale } from "next-intl/server";
import { WaitingList } from "@/features/workflows/components/waiting-list";
import { getWaitingQuery } from "@/features/workflows/server";
import { PageHeader } from "@/shared/components/page-header";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";

interface WaitingPageProps {
  params: Promise<{ locale: string }>;
}

export default async function WaitingPage({ params }: WaitingPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireModuleAccess("workflows");

  const [t, { rows, limited }] = await Promise.all([
    getTranslations("workflows"),
    getWaitingQuery(),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title={t("waiting-title")} />
      <WaitingList rows={rows} limited={limited} />
    </div>
  );
}
