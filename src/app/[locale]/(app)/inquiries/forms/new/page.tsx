import { getTranslations, setRequestLocale } from "next-intl/server";
import { BackToForms } from "@/features/inquiries/components/back-to-forms";
import { FormEditor } from "@/features/inquiries/components/form-editor";
import { listMembersQuery } from "@/features/inquiries/services/queries/list-members-query";
import { PageHeader } from "@/shared/components/page-header";
import { requirePermission } from "@/shared/lib/auth/require-permission";

interface NewFormPageProps {
  params: Promise<{ locale: string }>;
}

export default async function NewFormPage({ params }: NewFormPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { userId } = await requirePermission("inquiries.manage");
  const [t, members] = await Promise.all([
    getTranslations("inquiries"),
    listMembersQuery(),
  ]);

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <BackToForms />
        <PageHeader title={t("form-new")} />
      </div>
      <FormEditor members={members} currentUserId={userId} />
    </div>
  );
}
