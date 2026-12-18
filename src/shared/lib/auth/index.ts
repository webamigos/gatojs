import {
  betterAuth,
  type BetterAuthOptions,
  type GenericEndpointContext,
} from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import {
  APIError,
  createAuthMiddleware,
  getAuthoritativeSessionFromCtx,
  getSessionFromCtx,
} from "better-auth/api";
import { admin, organization } from "better-auth/plugins";
import { authPlugins } from "@/server-registry.generated";
import {
  enforceSignupPolicy,
  readBodyString,
} from "@/features/auth/services/signup-gate";
import {
  applySignupMembership,
  resolveSignupMembership,
} from "@/features/organizations/services/signup-membership";
import { getDefaultActiveOrganizationId } from "@/features/organizations/services/queries/default-organization-query";
import { trackServiceModeEntry } from "@/features/organizations/services/service-mode-entry";
import { env } from "@/env";
import type { Locale } from "@/i18n/config";
import { logger } from "@/shared/lib/logger";
import { emitEvent } from "@/shared/lib/events";
import { prisma } from "@/shared/lib/prisma";
import { assertNotImpersonating } from "./impersonation-block";
import { assertWellFormedIdsInRequestLocale } from "./malformed-id-guard";
import { createAdminRoles, assertAdminActionAllowed } from "./admin-access";
import {
  isGuardedAdminPath,
  requestedRoleOf,
  roleFromStored,
  targetRoleOf,
} from "./admin-guard";
import { isRedisConfigured } from "@/shared/lib/redis/client";
import { createSharedRateLimitStorage } from "./rate-limit-config";
import { USER_ROLES } from "./roles";
import { requiresAuthoritativeSession } from "./session-gate";
import {
  assertGlobalAdmin,
  requiresGlobalAdminInSingleOrg,
} from "./single-org-guard";
import { eventsPlugin } from "./events-plugin";
import { impersonationPlugin } from "./impersonation-plugin";
import { recordImpersonation } from "./impersonation-emit";
import { orgRoleGuardPlugin } from "./org-role-guard-plugin";
import { profileRulesPlugin } from "./profile-rules-plugin";
import {
  isInviteSignup,
  recordInviteSignupMember,
} from "./invite-signup-scope";
import { readImpersonationStart } from "./impersonation-start-scope";
import { readSignupMembership } from "./signup-membership-context";
import { signupEvents } from "./signup-events";

type UserCreateHooks = NonNullable<
  NonNullable<NonNullable<BetterAuthOptions["databaseHooks"]>["user"]>["create"]
>;

function withoutImpersonationReason(
  returned: unknown,
): Record<string, unknown> | null {
  if (typeof returned !== "object" || returned === null) {
    return null;
  }
  const body = returned as { session?: unknown };
  if (typeof body.session !== "object" || body.session === null) {
    return null;
  }
  const session = Object.fromEntries(
    Object.entries(body.session).filter(
      ([key]) => key !== "impersonationReason",
    ),
  );
  return { ...body, session };
}

async function isImpersonationSessionRequest(
  context: GenericEndpointContext | null,
): Promise<boolean> {
  if (!context) {
    return false;
  }
  const token = await context.getSignedCookie(
    context.context.authCookies.sessionToken.name,
    context.context.secret,
  );
  if (!token) {
    return false;
  }
  const row = await prisma.session.findUnique({
    where: { token },
    select: { impersonatedBy: true },
  });
  return Boolean(row?.impersonatedBy);
}

type MailLibrary = typeof import("@/shared/lib/mail");
type CoreEmails = typeof import("@/shared/lib/mail/emails");

async function sendCoreMail(
  request: Request | undefined,
  send: (
    mail: MailLibrary,
    emails: CoreEmails,
    locale: Locale,
  ) => ReturnType<MailLibrary["sendEmail"]>,
): Promise<void> {
  try {
    const [mail, emails] = await Promise.all([
      import("@/shared/lib/mail"),
      import("@/shared/lib/mail/emails"),
    ]);
    const result = await send(mail, emails, mail.localeFromRequest(request));
    if (!result.ok) {
      logger.error("[AUTH] Mail not delivered", { code: result.code });
    }
  } catch (error) {
    logger.error("[AUTH] Mail could not be sent", {
      err: error instanceof Error ? error.name : "unknown",
    });
  }
}

const verifyInvitedUserEmail: NonNullable<UserCreateHooks["before"]> = async (
  user,
) =>
  isInviteSignup() ? { data: { ...user, emailVerified: true } } : undefined;

export const auth = betterAuth({
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.APP_URL,
  database: prismaAdapter(prisma, {
    provider: "postgresql",
  }),
  advanced: {
    database: {
      generateId: "uuid",
    },
  },
  ...(isRedisConfigured()
    ? { rateLimit: { customStorage: createSharedRateLimitStorage() } }
    : {}),
  emailAndPassword: {
    enabled: true,
    autoSignIn: false,
    resetPasswordTokenExpiresIn: 60 * 60 * 48,
    revokeSessionsOnPasswordReset: true,
    async sendResetPassword({ user, url }, request) {
      await sendCoreMail(request, (mail, emails, locale) =>
        mail.sendEmail({
          template: emails.passwordResetEmail,
          to: user.email,
          props: { resetUrl: url },
          locale,
        }),
      );
    },
  },
  hooks: {
    after: createAuthMiddleware(async (ctx) => {
      const stripped = withoutImpersonationReason(ctx.context.returned);
      if (stripped !== null) {
        return ctx.json(stripped);
      }
    }),
    before: createAuthMiddleware(async (ctx) => {
      await assertWellFormedIdsInRequestLocale(
        ctx.request,
        ctx.path,
        ctx.body,
        ctx.query,
      );
      await assertNotImpersonating(ctx.path, ctx.body, () =>
        getAuthoritativeSessionFromCtx(ctx),
      );
      if (ctx.request && requiresAuthoritativeSession(ctx.path)) {
        const session = await getAuthoritativeSessionFromCtx(ctx);
        if (!session) {
          throw new APIError("UNAUTHORIZED", {
            code: "SESSION_EXPIRED",
            message: "Session expired",
          });
        }
      }
      if (isGuardedAdminPath(ctx.path)) {
        const session = await getAuthoritativeSessionFromCtx(ctx);
        if (!session && !ctx.request && !ctx.headers) {
          return;
        }
        assertAdminActionAllowed({
          path: ctx.path,
          actorRole: roleFromStored(session?.user.role),
          targetRole: await targetRoleOf(ctx.body),
          requestedRole: requestedRoleOf(ctx.body),
          adminImpersonation: env.ADMIN_IMPERSONATION,
          impersonationStartOpen: readImpersonationStart() !== undefined,
          sessionImpersonatedBy: session?.session.impersonatedBy ?? null,
        });
        return;
      }
      if (requiresGlobalAdminInSingleOrg(ctx.path, env.MULTI_ORG)) {
        const session = await getSessionFromCtx(ctx);
        assertGlobalAdmin(session?.user.role);
        return;
      }
      if (ctx.path !== "/sign-up/email") {
        return;
      }
      await enforceSignupPolicy(ctx.body, env.AUTH_PUBLIC_SIGNUP);
      const signupMembership = await resolveSignupMembership({
        multiOrg: env.MULTI_ORG,
        invitationId: readBodyString(ctx.body, "invitationId") ?? null,
        userName: readBodyString(ctx.body, "name") ?? "",
        email: readBodyString(ctx.body, "email"),
      });
      return { context: { signupMembership } };
    }),
  },
  databaseHooks: {
    user: {
      create: {
        before: verifyInvitedUserEmail,
        after: async (user, context) => {
          const membership = readSignupMembership(context);
          if (!membership) {
            return;
          }
          const applied = await applySignupMembership(user.id, membership);
          if (isInviteSignup()) {
            recordInviteSignupMember(applied.memberId);
            return;
          }
          const emits = signupEvents({
            userId: user.id,
            email: user.email,
            membership,
            applied,
          });
          for (const emit of emits) {
            await emitEvent(emit.origin, emit.name, emit.payload);
          }
        },
      },
    },
    session: {
      update: {
        before: async (data, context) => {
          if (!(await isImpersonationSessionRequest(context))) {
            return undefined;
          }
          return { data: { ...data, expiresAt: undefined } };
        },
      },
      create: {
        before: async (session) => {
          const start = readImpersonationStart();
          const impersonating =
            "impersonatedBy" in session && Boolean(session.impersonatedBy);
          return {
            data: {
              ...session,
              activeOrganizationId: await getDefaultActiveOrganizationId(
                session.userId,
              ),
              ...(impersonating && start
                ? { impersonationReason: start.reason }
                : {}),
            },
          };
        },
        after: async (session) => {
          await trackServiceModeEntry(session);
          const { impersonatedBy } = session;
          if (typeof impersonatedBy === "string" && impersonatedBy !== "") {
            await recordImpersonation("started", {
              ...session,
              impersonatedBy,
            });
          }
        },
      },
    },
  },
  session: {
    additionalFields: {
      impersonationReason: {
        type: "string",
        required: false,
        input: false,
        returned: false,
      },
    },
    cookieCache: {
      enabled: true,
      maxAge: 60 * 5,
    },
  },
  plugins: [
    admin({
      defaultRole: USER_ROLES.USER,
      bannedUserMessage:
        "This account is suspended. Contact the administrator.",
      adminRoles: [USER_ROLES.ADMIN, USER_ROLES.SUPERADMIN],
      impersonationSessionDuration: env.IMPERSONATION_SESSION_SECONDS,
      ...createAdminRoles({ adminImpersonation: env.ADMIN_IMPERSONATION }),
    }),
    organization({
      allowUserToCreateOrganization: async () => env.MULTI_ORG,
      schema: {
        organization: {
          additionalFields: {
            timezone: { type: "string", required: false, input: false },
          },
        },
      },
      async sendInvitationEmail(data, request) {
        await sendCoreMail(request, (mail, emails, locale) =>
          mail.sendEmail({
            template: emails.organizationInvitationEmail,
            to: data.email,
            props: {
              organizationName: data.organization.name,
              inviterName: data.inviter.user.name,
              acceptUrl: `${env.APP_URL.replace(/\/$/, "")}/accept-invitation/${data.id}`,
            },
            locale,
          }),
        );
      },
    }),
    orgRoleGuardPlugin,
    eventsPlugin,
    impersonationPlugin,
    ...authPlugins,
    profileRulesPlugin,
  ],
});
