import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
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
  if (typeof memberId !== "string" || memberId === "") {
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
            return;
          }
          const organizationId = targetOrganizationId(
            body.organizationId,
            session.session.activeOrganizationId,
          );
          if (organizationId === null) {
            throw roleNotAssignable();
          }
          const memberRole = await memberRoleOf(
            ctx.context.adapter,
            organizationId,
            session.user.id,
          );
          const targetCurrentRole =
            ctx.path === UPDATE_MEMBER_ROLE_PATH
              ? await targetCurrentRoleOf(
                  ctx.context.adapter,
                  organizationId,
                  body.memberId,
                )
              : null;
          const decision = decideRoleAssignment({
            catalog: roleCatalog,
            actor: { userRole: toUserRole(session.user.role), memberRole },
            targetCurrentRole,
            requestedRole: body.role,
          });
          if (decision.allowed) {
            return;
          }
          throw decision.code === "INVALID_ORGANIZATION_ROLE"
            ? invalidRole()
            : roleNotAssignable();
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;
