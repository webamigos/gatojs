import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { BackToForms } from "@/features/inquiries/components/back-to-forms";
import { FormAddress } from "@/features/inquiries/components/form-address";
import { FormEditor } from "@/features/inquiries/components/form-editor";
import { getFormQuery } from "@/features/inquiries/services/queries/get-form-query";
import { listMembersQuery } from "@/features/inquiries/services/queries/list-members-query";
import { PageHeader } from "@/shared/components/page-header";
import { requirePermission } from "@/shared/lib/auth/require-permission";

interface FormPageProps {
  params: Promise<{ locale: string; id: string }>;
}

export default async function FormPage({ params }: FormPageProps) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const { userId } = await requirePermission("inquiries.manage");
  const [form, members] = await Promise.all([
    getFormQuery(id),
    listMembersQuery(),
  ]);
  if (form === null) {
    notFound();
  }

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <BackToForms />
        <PageHeader title={form.title} />
        <FormAddress title={form.title} url={form.url} />
      </div>
      <FormEditor form={form} members={members} currentUserId={userId} />
    </div>
  );
}
