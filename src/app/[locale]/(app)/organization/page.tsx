import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { env } from "@/env";
import { OrganizationTimezoneForm } from "@/features/organizations/components/organization-timezone-form";
import { cachedTimezoneOptions } from "@/features/organizations/contracts/timezone-options";
import { getOrganizationSettingsQuery } from "@/features/organizations/services/queries/organization-settings-query";
import { PageHeader } from "@/shared/components/page-header";
import { Slot } from "@/shared/components/slot";
import { can } from "@/shared/lib/auth/permissions";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";

interface OrganizationSettingsPageProps {
  params: Promise<{ locale: string }>;
}

export default async function OrganizationSettingsPage({
  params,
}: OrganizationSettingsPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const context = await requireModuleAccess("organizations");
  if (!can(context, "organizations.manage-settings")) {
    notFound();
  }
  const settings = await getOrganizationSettingsQuery();
  const t = await getTranslations("organizations");
  return (
    <div className="space-y-6">
      <PageHeader
        title={t("settings-title")}
        description={t("settings-description")}
      />
      <OrganizationTimezoneForm
        timezone={settings.timezone}
        appTimezone={settings.appTimezone}
        options={cachedTimezoneOptions(new Date())}
      />
      <Slot
        id="organizations.settings.sections"
        context={{ organizationId: settings.organizationId }}
        viewer={{
          userRole: context.userRole,
          orgRole: context.orgRole,
          multiOrg: env.MULTI_ORG,
        }}
      />
    </div>
  );
}
