import { cache } from "react";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/routing";
import { devtoolsProbe } from "@/shared/lib/devtools/probe";
import { gatoConfig } from "@/server-registry.generated";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { resolveTimezone } from "@/shared/lib/timezone";
import {
  readAuthoritativeSession,
  rememberRequestOrganization,
  requestAuthGeneration,
} from "./request-auth";
import { roleCatalog } from "./project-roles";
import { resolveMemberRole, type ResolvedRole } from "./role-catalog";
import {
  ORG_ROLES,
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
  memberRole?: string;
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

async function findMemberRole(
  organizationId: string,
  userId: string,
): Promise<{ role: string } | null> {
  return prisma.member.findFirst({
    where: { organizationId, userId },
    select: { role: true },
  });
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
    memberRole: string | null;
    roleKnown: boolean;
    userRole: UserRole;
    serviceMode: boolean;
  },
): void {
  devtoolsProbe.record("context", () => ({
    outcome,
    userId: fields.userId,
    organizationId: fields.organizationId,
    orgRole: fields.orgRole,
    memberRole: fields.memberRole,
    roleKnown: fields.roleKnown,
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
    memberRole: null,
    roleKnown: false,
    userRole,
    serviceMode: false,
  });
  return new NoOrganizationError();
}

const SERVICE_MODE_ROLE: ResolvedRole = {
  base: ORG_ROLES.OWNER,
  name: ORG_ROLES.OWNER,
  known: true,
};

const warnedUnknownRoles = new Set<string>();

function resolveStoredRole(stored: string): ResolvedRole {
  const resolved = resolveMemberRole(roleCatalog, stored);
  if (!resolved.known && !warnedUnknownRoles.has(resolved.name)) {
    warnedUnknownRoles.add(resolved.name);
    logger.warn("[AUTH] Organization role is not declared; acting as member", {
      code: "ORGANIZATION_ROLE_UNKNOWN",
      role: resolved.name,
    });
  }
  return resolved;
}

export function getOrgContext(): Promise<OrgContext> {
  return resolveOnce(requestAuthGeneration());
}

const resolveOnce = cache(async (generation: symbol): Promise<OrgContext> => {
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
  const memberRead = findMemberRole(organizationId, userId);
  const organizationRead = findOrganizationTimezone(organizationId);
  // WHY: both reads settle before one is awaited, so a refusal of the user wins over a failed
  // timezone read and no rejection is left unhandled.
  await Promise.allSettled([memberRead, organizationRead]);
  const member = await memberRead;
  if (!member && userRole !== USER_ROLES.SUPERADMIN) {
    throw refuseWithoutOrganization(userId, organizationId, userRole);
  }
  const organization = await organizationRead;
  if (!organization) {
    throw refuseWithoutOrganization(userId, organizationId, userRole);
  }
  const role = member ? resolveStoredRole(member.role) : SERVICE_MODE_ROLE;
  const serviceMode = !member;
  recordContext("ok", {
    userId,
    organizationId,
    orgRole: role.base,
    memberRole: role.name,
    roleKnown: role.known,
    userRole,
    serviceMode,
  });
  rememberRequestOrganization(generation, organizationId);
  return {
    userId,
    organizationId,
    orgRole: role.base,
    memberRole: role.name,
    userRole,
    serviceMode,
    impersonatedBy,
    timezone: effectiveTimezone(organization.timezone),
  };
});
