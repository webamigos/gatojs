import { getTranslations, setRequestLocale } from "next-intl/server";
import { BackToList } from "@/features/contacts/components/back-to-list";
import { GroupsCard } from "@/features/contacts/components/groups-card";
import { listGroupsQuery } from "@/features/contacts/services/queries/list-groups-query";
import { PageHeader } from "@/shared/components/page-header";
import { can } from "@/shared/lib/auth/permissions";
import { requirePermission } from "@/shared/lib/auth/require-permission";

interface GroupsPageProps {
  params: Promise<{ locale: string }>;
}

export default async function GroupsPage({ params }: GroupsPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const context = await requirePermission("contacts.view");
  const [t, groups] = await Promise.all([
    getTranslations("contacts"),
    listGroupsQuery(),
  ]);

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-4">
        <BackToList list="companies" />
        <PageHeader title={t("groups-title")} />
      </div>
      <GroupsCard groups={groups} canManage={can(context, "contacts.manage")} />
    </div>
  );
}
