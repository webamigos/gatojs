import { getTranslations, setRequestLocale } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button-variants";
import { BackToInquiries } from "@/features/inquiries/components/back-to-inquiries";
import { FormsList } from "@/features/inquiries/components/forms-list";
import { SettingsCard } from "@/features/inquiries/components/settings-card";
import { getSettingsQuery } from "@/features/inquiries/services/queries/get-settings-query";
import { listFormsQuery } from "@/features/inquiries/services/queries/list-forms-query";
import { Link } from "@/i18n/routing";
import { PageHeader } from "@/shared/components/page-header";
import { requirePermission } from "@/shared/lib/auth/require-permission";

interface FormsPageProps {
  params: Promise<{ locale: string }>;
}

export default async function FormsPage({ params }: FormsPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requirePermission("inquiries.manage");
  const [t, forms, settings] = await Promise.all([
    getTranslations("inquiries"),
    listFormsQuery(),
    getSettingsQuery(),
  ]);

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <BackToInquiries />
        <PageHeader
          title={t("forms-title")}
          description={t("forms-description")}
          actions={
            <Link href="/inquiries/forms/new" className={buttonVariants()}>
              {t("forms-add")}
            </Link>
          }
        />
      </div>
      <FormsList forms={forms} />
      <SettingsCard settings={settings} />
    </div>
  );
}
