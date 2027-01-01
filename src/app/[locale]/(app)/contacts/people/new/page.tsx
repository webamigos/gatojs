import { getTranslations, setRequestLocale } from "next-intl/server";
import { BackToList } from "@/features/contacts/components/back-to-list";
import { PersonForm } from "@/features/contacts/components/person-form";
import { PageHeader } from "@/shared/components/page-header";
import { requirePermission } from "@/shared/lib/auth/require-permission";

interface NewPersonPageProps {
  params: Promise<{ locale: string }>;
}

export default async function NewPersonPage({ params }: NewPersonPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requirePermission("contacts.edit");
  const t = await getTranslations("contacts");

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <BackToList list="people" />
        <PageHeader title={t("person-new")} />
      </div>
      <PersonForm />
    </div>
  );
}
