import { appTimezone, getOrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { resolveTimezone } from "@/shared/lib/timezone";
import type { OrganizationSettings } from "../../contracts/organization-settings.types";

export async function getOrganizationSettingsQuery(): Promise<OrganizationSettings> {
  const { organizationId } = await getOrgContext();
  const { timezone } = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { timezone: true },
  });
  const defaultTimezone = appTimezone();
  return {
    organizationId,
    timezone,
    effectiveTimezone: resolveTimezone(timezone, defaultTimezone),
    appTimezone: defaultTimezone,
  };
}
