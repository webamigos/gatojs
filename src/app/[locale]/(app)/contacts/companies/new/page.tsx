import { getTranslations, setRequestLocale } from "next-intl/server";
import { BackToCompanies } from "@/features/contacts/components/back-to-companies";
import { CompanyForm } from "@/features/contacts/components/company-form";
import { listOwnersQuery } from "@/features/contacts/services/queries/list-owners-query";
import { PageHeader } from "@/shared/components/page-header";
import { requirePermission } from "@/shared/lib/auth/require-permission";

interface NewCompanyPageProps {
  params: Promise<{ locale: string }>;
}

export default async function NewCompanyPage({ params }: NewCompanyPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requirePermission("contacts.edit");
  const [t, owners] = await Promise.all([
    getTranslations("contacts"),
    listOwnersQuery(),
  ]);

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <BackToCompanies />
        <PageHeader title={t("company-new")} />
      </div>
      <CompanyForm owners={owners} />
    </div>
  );
}
