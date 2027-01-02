import { getTranslations, setRequestLocale } from "next-intl/server";
import { BackToQuotes } from "@/features/quotes/components/back-to-quotes";
import { SettingsForm } from "@/features/quotes/components/settings-form";
import { getSettingsQuery } from "@/features/quotes/services/queries/get-settings-query";
import { PageHeader } from "@/shared/components/page-header";
import { requirePermission } from "@/shared/lib/auth/require-permission";

interface QuoteSettingsPageProps {
  params: Promise<{ locale: string }>;
}

export default async function QuoteSettingsPage({
  params,
}: QuoteSettingsPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requirePermission("quotes.manage");
  const [t, settings] = await Promise.all([
    getTranslations("quotes"),
    getSettingsQuery(),
  ]);

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <BackToQuotes />
        <PageHeader title={t("settings-title")} />
      </div>
      <SettingsForm settings={settings} />
    </div>
  );
}
