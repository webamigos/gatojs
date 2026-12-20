import { cache } from "react";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/routing";
import { devtoolsProbe } from "@/shared/lib/devtools/probe";
import { gatoConfig } from "@/server-registry.generated";
import { prisma } from "@/shared/lib/prisma";
import { resolveTimezone } from "@/shared/lib/timezone";
import {
  readAuthoritativeSession,
  requestAuthGeneration,
} from "./request-auth";
import {
  ORG_ROLES,
  toOrgRole,
  toUserRole,
  USER_ROLES,
  type OrgRole,
  type UserRole,
} from "./roles";

export class NoOrganizationError extends Error {
  constructor() {
    super("User is not a member of the active organization");
    this.name = "NoOrganizationError";
  }
}

export interface OrgContext {
  userId: string;
  organizationId: string;
  orgRole: OrgRole;
  userRole: UserRole;
  serviceMode: boolean;
  impersonatedBy: string | null;
  timezone: string;
}

export function appTimezone(): string {
  return resolveTimezone(null, gatoConfig.timezone);
}

function effectiveTimezone(organizationTimezone: string | null): string {
  return resolveTimezone(organizationTimezone, gatoConfig.timezone);
}

async function findOrganizationTimezone(
  organizationId: string,
): Promise<{ timezone: string | null } | null> {
  return prisma.organization.findUnique({
    where: { id: organizationId },
    select: { timezone: true },
  });
}

function recordContext(
  outcome: "ok" | "no-organization",
  fields: {
    userId: string;
    organizationId: string | null;
    orgRole: OrgRole | null;
    userRole: UserRole;
    serviceMode: boolean;
  },
): void {
  devtoolsProbe.record("context", () => ({
    outcome,
    userId: fields.userId,
    organizationId: fields.organizationId,
    orgRole: fields.orgRole,
    userRole: fields.userRole,
    serviceMode: fields.serviceMode,
  }));
}

function refuseWithoutOrganization(
  userId: string,
  organizationId: string | null,
  userRole: UserRole,
): NoOrganizationError {
  recordContext("no-organization", {
    userId,
    organizationId,
    orgRole: null,
    userRole,
    serviceMode: false,
  });
  return new NoOrganizationError();
}

export function getOrgContext(): Promise<OrgContext> {
  return resolveOnce(requestAuthGeneration());
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- the generation is the cache key
const resolveOnce = cache(async (_generation: number): Promise<OrgContext> => {
  const session = await readAuthoritativeSession();
  if (!session?.user) {
    return redirect({ href: "/sign-in", locale: await getLocale() });
  }
  const organizationId = session.session.activeOrganizationId ?? null;
  const userId = session.user.id;
  const userRole = toUserRole(session.user.role);
  const impersonatedBy = session.session.impersonatedBy ?? null;
  if (!organizationId) {
    throw refuseWithoutOrganization(userId, null, userRole);
  }
  const member = await prisma.member.findFirst({
    where: { organizationId, userId },
    select: { role: true, organization: { select: { timezone: true } } },
  });
  if (member) {
    const orgRole = toOrgRole(member.role);
    recordContext("ok", {
      userId,
      organizationId,
      orgRole,
      userRole,
      serviceMode: false,
    });
    return {
      userId,
      organizationId,
      orgRole,
      userRole,
      serviceMode: false,
      impersonatedBy,
      timezone: effectiveTimezone(member.organization.timezone),
    };
  }
  if (userRole !== USER_ROLES.SUPERADMIN) {
    throw refuseWithoutOrganization(userId, organizationId, userRole);
  }
  const enteredOrganization = await findOrganizationTimezone(organizationId);
  if (enteredOrganization) {
    recordContext("ok", {
      userId,
      organizationId,
      orgRole: ORG_ROLES.OWNER,
      userRole,
      serviceMode: true,
    });
    return {
      userId,
      organizationId,
      orgRole: ORG_ROLES.OWNER,
      userRole,
      serviceMode: true,
      impersonatedBy,
      timezone: effectiveTimezone(enteredOrganization.timezone),
    };
  }
  throw refuseWithoutOrganization(userId, organizationId, userRole);
});
