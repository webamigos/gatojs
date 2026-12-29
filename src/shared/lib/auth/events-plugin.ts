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
import { runForOrganization } from "@/shared/lib/tenant-scope";
import {
  acceptedUserInputFields,
  passwordChangedPayload,
  writtenUserFields,
} from "./account-events";
import {
  ORGANIZATION_EVENT_PATHS,
  field,
  organizationEvents,
  readMember,
  type DeletedOrganization,
  type PreviousMemberRole,
} from "./organization-events";
import {
  CHANGE_PASSWORD_PATH,
  passwordWasStored,
  RESET_PASSWORD_PATH,
} from "./password-change-cleanup";

const UPDATE_MEMBER_ROLE_PATH = "/organization/update-member-role";
const DELETE_ORGANIZATION_PATH = "/organization/delete";
const UPDATE_USER_PATH = "/update-user";
const REVOKE_SESSIONS_PATH = "/revoke-sessions";
const REVOKE_OTHER_SESSIONS_PATH = "/revoke-other-sessions";

function stringField(value: unknown, key: string): string | null {
  const found = field(value, key);
  return typeof found === "string" ? found : null;
}

export async function emitLogged<N extends EventName>(
  path: string,
  emit: { origin: OriginOf<N>; name: N; payload: EventPayload<N> },
): Promise<void> {
  const origin: EventOrigin = emit.origin;
  const deliver = () => emitEvent(emit.origin, emit.name, emit.payload);
  try {
    if (origin.organizationId === null) {
      await deliver();
    } else {
      await runForOrganization(
        origin.organizationId,
        "auth: an auth event belongs to its own organization",
        deliver,
      );
    }
  } catch (error) {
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
          const memberId = stringField(ctx.body, "memberId");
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
          const organizationId = stringField(ctx.body, "organizationId");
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
        matcher: (context) => ORGANIZATION_EVENT_PATHS.has(context.path),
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
          if (field(ctx.context.returned, "status") !== true) {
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
            impersonatedBy: stringField(session.session, "impersonatedBy"),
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
          const changedUserId = stringField(
            field(ctx.context.returned, "user"),
            "id",
          );
          const refusedAfterStoring =
            changedUserId === null && passwordWasStored(ctx.context);
          if (changedUserId === null && !refusedAfterStoring) {
            return;
          }
          const session = await getSessionFromCtx(ctx);
          const userId = changedUserId ?? session?.user.id;
          if (userId === undefined) {
            return;
          }
          const self = userEventOrigin({
            userId,
            impersonatedBy: stringField(session?.session, "impersonatedBy"),
          });
          await emitLogged(ctx.path, {
            origin: self,
            name: "account.password-changed",
            payload: passwordChangedPayload({
              userId,
              method: "change",
              body: refusedAfterStoring ? null : ctx.body,
            }),
          });
        }),
      },
      {
        matcher: (context) =>
          context.path === REVOKE_SESSIONS_PATH ||
          context.path === REVOKE_OTHER_SESSIONS_PATH,
        handler: createAuthMiddleware(async (ctx) => {
          if (field(ctx.context.returned, "status") !== true) {
            return;
          }
          // WHY: /revoke-sessions deletes the current session, so read the one taken before the change.
          const session = ctx.context.session;
          if (!session) {
            return;
          }
          const userId = session.user.id;
          const self = userEventOrigin({
            userId,
            impersonatedBy: stringField(session.session, "impersonatedBy"),
          });
          await emitLogged(ctx.path, {
            origin: self,
            name: "account.sessions-revoked",
            payload: {
              userId,
              currentSessionKept: ctx.path === REVOKE_OTHER_SESSIONS_PATH,
            },
          });
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;
