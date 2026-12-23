import { APIError } from "better-auth/api";
import { IntlMessageFormat } from "intl-messageformat";
import { defaultLocale } from "@/i18n/config";
import { sameEmail } from "@/shared/lib/email-filter";
import { idSchema } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { roleCatalog } from "@/shared/lib/auth/project-roles";
import { isDeclaredRole } from "@/shared/lib/auth/role-catalog";
import { ORG_ROLES } from "@/shared/lib/auth/roles";
import { joinOrganizationCommand } from "./commands/member-commands";
import { createOrganizationWithOwnerCommand } from "./commands/organization-commands";

export const NOT_CONFIGURED_MESSAGE =
  "The app is not configured: run npm run admin:create";

export type SignupMembership =
  | {
      action: "join";
      organizationId: string;
      role: string;
      invitationId?: string;
    }
  | {
      action: "create";
      organizationName: string;
      role: "owner";
      invitationId?: undefined;
    };

export interface AppliedSignupMembership {
  organizationId: string;
  memberId: string | null;
}

export interface ResolveSignupMembershipInput {
  multiOrg: boolean;
  invitationId: string | null;
  userName: string;
  email?: string;
}

const DEFAULT_ORGANIZATION_NAME_KEY = "default-organization-name";

async function defaultOrganizationName(userName: string): Promise<string> {
  // WHY: the server registry loads auth hooks that import this file, so it is read lazily.
  const { loadMessages } = await import("@/i18n/load-messages");
  const messages = await loadMessages(defaultLocale);
  const organizations: unknown = messages.organizations;
  const message =
    typeof organizations === "object" && organizations !== null
      ? (organizations as Record<string, unknown>)[
          DEFAULT_ORGANIZATION_NAME_KEY
        ]
      : undefined;
  if (typeof message !== "string") {
    throw new Error(
      `Missing message organizations.${DEFAULT_ORGANIZATION_NAME_KEY} (${defaultLocale})`,
    );
  }
  return String(
    new IntlMessageFormat(message, defaultLocale).format({ name: userName }),
  );
}

export function invalidInvitation(): APIError {
  return new APIError("FORBIDDEN", {
    code: "INVITATION_INVALID",
    message: "The invitation is invalid or has expired",
  });
}

async function resolveInvitation(
  invitationId: string,
  email: string | undefined,
): Promise<SignupMembership> {
  const parsedId = idSchema.safeParse(invitationId);
  if (!email || !parsedId.success) {
    throw invalidInvitation();
  }
  const invitation = await withoutTenantScope(
    "sign-up: invitation lookup by id and email",
    () =>
      prisma.invitation.findFirst({
        where: {
          id: parsedId.data,
          email: sameEmail(email),
          status: "pending",
          expiresAt: { gt: new Date() },
        },
        select: { id: true, organizationId: true, role: true },
      }),
  );
  if (!invitation) {
    throw invalidInvitation();
  }
  return {
    action: "join",
    organizationId: invitation.organizationId,
    role: isDeclaredRole(roleCatalog, invitation.role)
      ? invitation.role
      : ORG_ROLES.MEMBER,
    invitationId: invitation.id,
  };
}

export async function resolveSignupMembership(
  input: ResolveSignupMembershipInput,
): Promise<SignupMembership> {
  if (input.invitationId) {
    return resolveInvitation(input.invitationId, input.email);
  }
  if (input.multiOrg) {
    return {
      action: "create",
      organizationName: await defaultOrganizationName(input.userName),
      role: ORG_ROLES.OWNER,
    };
  }
  const organization = await prisma.organization.findFirst({
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (!organization) {
    throw new APIError("INTERNAL_SERVER_ERROR", {
      code: "APP_NOT_CONFIGURED",
      message: NOT_CONFIGURED_MESSAGE,
    });
  }
  return {
    action: "join",
    organizationId: organization.id,
    role: ORG_ROLES.MEMBER,
  };
}

export async function applySignupMembership(
  userId: string,
  membership: SignupMembership,
): Promise<AppliedSignupMembership> {
  if (membership.action === "create") {
    const organization = await createOrganizationWithOwnerCommand({
      name: membership.organizationName,
      ownerId: userId,
    });
    return { organizationId: organization.id, memberId: null };
  }
  const { memberId } = await joinOrganizationCommand({
    userId,
    organizationId: membership.organizationId,
    role: membership.role,
    invitationId: membership.invitationId,
  });
  return { organizationId: membership.organizationId, memberId };
}
