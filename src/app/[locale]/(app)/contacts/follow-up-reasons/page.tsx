import { getTranslations, setRequestLocale } from "next-intl/server";
import { BackToList } from "@/features/contacts/components/back-to-list";
import { FollowUpReasonsCard } from "@/features/contacts/components/follow-up-reasons-card";
import { listFollowUpReasonsQuery } from "@/features/contacts/services/queries/list-follow-up-reasons-query";
import { PageHeader } from "@/shared/components/page-header";
import { can } from "@/shared/lib/auth/permissions";
import { requirePermission } from "@/shared/lib/auth/require-permission";

interface FollowUpReasonsPageProps {
  params: Promise<{ locale: string }>;
}

export default async function FollowUpReasonsPage({
  params,
}: FollowUpReasonsPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const context = await requirePermission("contacts.view");
  const [t, reasons] = await Promise.all([
    getTranslations("contacts"),
    listFollowUpReasonsQuery(),
  ]);

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <BackToList list="follow-ups" />
        <PageHeader title={t("reasons-title")} />
      </div>
      <FollowUpReasonsCard
        reasons={reasons}
        canManage={can(context, "contacts.manage")}
      />
    </div>
  );
}
