import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import type {
  EventName,
  EventOrigin,
  EventPayload,
  OriginOf,
} from "@/shared/lib/events/define-events";
import { userEventOrigin } from "@/shared/lib/events/define-events";
import { emitEvent } from "@/shared/lib/events/emit-event";
import { logger } from "@/shared/lib/logger";
import {
  acceptedUserInputFields,
  passwordChangedPayload,
  writtenUserFields,
} from "./account-events";
import {
  ORGANIZATION_EVENT_PATHS,
  organizationEvents,
  readMember,
  type DeletedOrganization,
  type PreviousMemberRole,
} from "./organization-events";

const UPDATE_MEMBER_ROLE_PATH = "/organization/update-member-role";
const DELETE_ORGANIZATION_PATH = "/organization/delete";
const UPDATE_USER_PATH = "/update-user";
const CHANGE_PASSWORD_PATH = "/change-password";
const RESET_PASSWORD_PATH = "/reset-password";

function readBodyString(body: unknown, key: string): string | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "string" ? value : null;
}

async function emitLogged<N extends EventName>(
  path: string,
  emit: { origin: OriginOf<N>; name: N; payload: EventPayload<N> },
): Promise<void> {
  try {
    await emitEvent(emit.origin, emit.name, emit.payload);
  } catch (error) {
    const origin: EventOrigin = emit.origin;
    const scopeKey =
      origin.organizationId === null
        ? { userId: origin.actorUserId }
        : { organizationId: origin.organizationId };
    logger.error("Auth event failed", {
      path,
      event: emit.name,
      ...scopeKey,
      error,
    });
  }
}

export async function emitPasswordReset(userId: string): Promise<void> {
  await emitLogged(RESET_PASSWORD_PATH, {
    origin: userEventOrigin({ userId, impersonatedBy: null }),
    name: "account.password-changed",
    payload: passwordChangedPayload({ userId, method: "reset", body: null }),
  });
}

function returnedUserId(returned: unknown): string | null {
  if (typeof returned !== "object" || returned === null) {
    return null;
  }
  const user = (returned as { user?: unknown }).user;
  if (typeof user !== "object" || user === null) {
    return null;
  }
  const id = (user as { id?: unknown }).id;
  return typeof id === "string" ? id : null;
}

function isUpdateSuccess(returned: unknown): boolean {
  return (
    typeof returned === "object" &&
    returned !== null &&
    (returned as { status?: unknown }).status === true
  );
}

function readImpersonatedBy(session: unknown): string | null {
  if (typeof session !== "object" || session === null) {
    return null;
  }
  const impersonatedBy = (session as { impersonatedBy?: unknown })
    .impersonatedBy;
  return typeof impersonatedBy === "string" ? impersonatedBy : null;
}

function logSkippedRoleChange(path: string, returned: unknown): void {
  const member = readMember(returned);
  if (path === UPDATE_MEMBER_ROLE_PATH && member) {
    logger.error("Auth event skipped", {
      path,
      memberId: member.id,
      reason: "previous role unknown",
    });
  }
}

export const eventsPlugin = {
  id: "gato-events",
  hooks: {
    before: [
      {
        matcher: (context) => context.path === UPDATE_MEMBER_ROLE_PATH,
        handler: createAuthMiddleware(async (ctx) => {
          const memberId = readBodyString(ctx.body, "memberId");
          if (memberId === null) {
            return;
          }
          const member = await ctx.context.adapter.findOne<{ role: string }>({
            model: "member",
            where: [{ field: "id", value: memberId }],
          });
          if (!member) {
            return;
          }
          return {
            context: {
              previousMemberRole: { memberId, role: member.role },
            },
          };
        }),
      },
      {
        matcher: (context) => context.path === DELETE_ORGANIZATION_PATH,
        handler: createAuthMiddleware(async (ctx) => {
          const organizationId = readBodyString(ctx.body, "organizationId");
          if (organizationId === null) {
            return;
          }
          const organization = await ctx.context.adapter.findOne<{
            id: string;
            name: string;
          }>({
            model: "organization",
            where: [{ field: "id", value: organizationId }],
          });
          if (!organization) {
            return;
          }
          return {
            context: {
              deletedOrganization: { organizationId, name: organization.name },
            },
          };
        }),
      },
    ],
    after: [
      {
        matcher: (context) =>
          context.path !== undefined &&
          ORGANIZATION_EVENT_PATHS.has(context.path),
        handler: createAuthMiddleware(async (ctx) => {
          const session = await getSessionFromCtx(ctx);
          const returned = ctx.context.returned;
          const emits = organizationEvents({
            path: ctx.path,
            actorUserId: session?.user.id ?? null,
            returned,
            previousRole: (ctx as { previousMemberRole?: PreviousMemberRole })
              .previousMemberRole,
            deletedOrganization: (
              ctx as { deletedOrganization?: DeletedOrganization }
            ).deletedOrganization,
          });
          if (emits.length === 0) {
            logSkippedRoleChange(ctx.path, returned);
            return;
          }
          for (const emit of emits) {
            await emitLogged(ctx.path, emit);
          }
        }),
      },
      {
        matcher: (context) => context.path === UPDATE_USER_PATH,
        handler: createAuthMiddleware(async (ctx) => {
          if (!isUpdateSuccess(ctx.context.returned)) {
            return;
          }
          const session = await getSessionFromCtx(ctx);
          if (!session) {
            return;
          }
          const fields = writtenUserFields(
            ctx.body,
            acceptedUserInputFields(ctx.context.options),
          );
          if (fields.length === 0) {
            return;
          }
          const userId = session.user.id;
          const self = userEventOrigin({
            userId,
            impersonatedBy: readImpersonatedBy(session.session),
          });
          await emitLogged(ctx.path, {
            origin: self,
            name: "account.profile-updated",
            payload: { userId, fields },
          });
        }),
      },
      {
        matcher: (context) => context.path === CHANGE_PASSWORD_PATH,
        handler: createAuthMiddleware(async (ctx) => {
          const userId = returnedUserId(ctx.context.returned);
          if (userId === null) {
            return;
          }
          const session = await getSessionFromCtx(ctx);
          const self = userEventOrigin({
            userId,
            impersonatedBy: readImpersonatedBy(session?.session),
          });
          await emitLogged(ctx.path, {
            origin: self,
            name: "account.password-changed",
            payload: passwordChangedPayload({
              userId,
              method: "change",
              body: ctx.body,
            }),
          });
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;
