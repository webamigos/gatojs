import { getTranslations, setRequestLocale } from "next-intl/server";
import { BackToList } from "@/features/contacts/components/back-to-list";
import { CompanyForm } from "@/features/contacts/components/company-form";
import { listGroupOptionsQuery } from "@/features/contacts/services/queries/list-group-options-query";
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
  const [t, owners, groups] = await Promise.all([
    getTranslations("contacts"),
    listOwnersQuery(),
    listGroupOptionsQuery(),
  ]);

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <BackToList list="companies" />
        <PageHeader title={t("company-new")} />
      </div>
      <CompanyForm owners={owners} groups={groups} />
    </div>
  );
}
