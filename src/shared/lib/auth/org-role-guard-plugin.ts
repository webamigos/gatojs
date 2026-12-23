import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import { sameEmail } from "@/shared/lib/email-filter";
import { roleCatalog } from "./project-roles";
import { isDeclaredRole } from "./role-catalog";
import { decideRoleAssignment } from "./role-assignment";
import { toUserRole } from "./roles";

const INVITE_MEMBER_PATH = "/organization/invite-member";
const UPDATE_MEMBER_ROLE_PATH = "/organization/update-member-role";

const ROLE_PATHS: ReadonlySet<string> = new Set([
  INVITE_MEMBER_PATH,
  UPDATE_MEMBER_ROLE_PATH,
]);

interface RoleRequestBody {
  role?: unknown;
  organizationId?: unknown;
  memberId?: unknown;
  email?: unknown;
  resend?: unknown;
}

function readBody(body: unknown): RoleRequestBody {
  return typeof body === "object" && body !== null
    ? (body as RoleRequestBody)
    : {};
}

function invalidRole(): APIError {
  return new APIError("BAD_REQUEST", {
    code: "INVALID_ORGANIZATION_ROLE",
    message: "Invalid organization role",
  });
}

function unauthorized(): APIError {
  return new APIError("UNAUTHORIZED", {
    code: "UNAUTHORIZED",
    message: "Unauthorized",
  });
}

function roleNotAssignable(): APIError {
  return new APIError("FORBIDDEN", {
    code: "ROLE_NOT_ASSIGNABLE",
    message: "You cannot assign this role",
  });
}

// WHY: mirrors better-auth's `body.organizationId || activeOrganizationId`,
// so the guard decides in the same organization the endpoint writes to.
function targetOrganizationId(
  bodyOrganizationId: unknown,
  activeOrganizationId: string | null | undefined,
): string | null {
  if (typeof bodyOrganizationId === "string" && bodyOrganizationId !== "") {
    return bodyOrganizationId;
  }
  if (
    bodyOrganizationId !== undefined &&
    bodyOrganizationId !== null &&
    bodyOrganizationId !== ""
  ) {
    return null;
  }
  return activeOrganizationId ?? null;
}

type AuthAdapter = GenericEndpointContext["context"]["adapter"];

async function memberRoleOf(
  adapter: AuthAdapter,
  organizationId: string,
  userId: string,
): Promise<string | null> {
  const member = await adapter.findOne<{ role: string }>({
    model: "member",
    where: [
      { field: "organizationId", value: organizationId },
      { field: "userId", value: userId },
    ],
  });
  return member?.role ?? null;
}

async function targetCurrentRoleOf(
  adapter: AuthAdapter,
  organizationId: string,
  memberId: unknown,
): Promise<string> {
  if (typeof memberId !== "string") {
    throw roleNotAssignable();
  }
  const target = await adapter.findOne<{ role: string }>({
    model: "member",
    where: [
      { field: "id", value: memberId },
      { field: "organizationId", value: organizationId },
    ],
  });
  if (target === null) {
    throw roleNotAssignable();
  }
  return target.role;
}

async function pendingInvitationRolesOf(
  adapter: AuthAdapter,
  organizationId: string,
  email: unknown,
): Promise<string[]> {
  if (typeof email !== "string") {
    throw roleNotAssignable();
  }
  const sameAddress = sameEmail(email.toLowerCase());
  const invitations = await adapter.findMany<{ role: string }>({
    model: "invitation",
    where: [
      { field: "email", value: sameAddress.equals, mode: sameAddress.mode },
      { field: "organizationId", value: organizationId },
      { field: "status", value: "pending" },
      { field: "expiresAt", value: new Date(), operator: "gt" },
    ],
  });
  return invitations.map((invitation) => invitation.role);
}

export const orgRoleGuardPlugin = {
  id: "gato-org-role-guard",
  hooks: {
    before: [
      {
        matcher: (context) =>
          context.path !== undefined && ROLE_PATHS.has(context.path),
        handler: createAuthMiddleware(async (ctx) => {
          const body = readBody(ctx.body);
          if (!isDeclaredRole(roleCatalog, body.role)) {
            throw invalidRole();
          }
          const session = await getSessionFromCtx(ctx);
          if (session === null) {
            throw unauthorized();
          }
          const organizationId = targetOrganizationId(
            body.organizationId,
            session.session.activeOrganizationId,
          );
          if (organizationId === null) {
            throw roleNotAssignable();
          }
          const adapter = ctx.context.adapter;
          const actor = {
            userRole: toUserRole(session.user.role),
            memberRole: await memberRoleOf(
              adapter,
              organizationId,
              session.user.id,
            ),
          };
          const targetCurrentRole =
            ctx.path === UPDATE_MEMBER_ROLE_PATH
              ? await targetCurrentRoleOf(
                  adapter,
                  organizationId,
                  body.memberId,
                )
              : null;
          const storedInvitationRoles =
            ctx.path === INVITE_MEMBER_PATH && body.resend
              ? await pendingInvitationRolesOf(
                  adapter,
                  organizationId,
                  body.email,
                )
              : [];
          const allowed = [body.role, ...storedInvitationRoles].every(
            (requestedRole) =>
              decideRoleAssignment({
                catalog: roleCatalog,
                actor,
                targetCurrentRole,
                requestedRole,
              }).allowed,
          );
          if (!allowed) {
            throw roleNotAssignable();
          }
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;
