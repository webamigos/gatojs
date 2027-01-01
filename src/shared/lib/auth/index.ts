import { betterAuth, type GenericEndpointContext } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import {
  APIError,
  createAuthMiddleware,
  getAuthoritativeSessionFromCtx,
  getSessionFromCtx,
} from "better-auth/api";
import { admin, organization } from "better-auth/plugins";
import {
  authPlugins,
  gatoConfig,
  signupFieldDefinitions,
} from "@/server-registry.generated";
import { getDefaultActiveOrganizationId } from "@/features/organizations/services/queries/default-organization-query";
import { trackServiceModeEntry } from "@/features/organizations/services/service-mode-entry";
import { env } from "@/env";
import { project } from "@/shared/config/project";
import { homePath } from "@/shared/lib/app/home-path";
import { deleteOrganizationCalls } from "@/shared/lib/call-log/delete-organization-calls";
import { logger } from "@/shared/lib/logger";
import { authPrisma, prisma } from "@/shared/lib/prisma";
import { assertNotImpersonating } from "./impersonation-block";
import { sendInvitationMail } from "./invitation-mail";
import {
  assertInvitationAddressConfirmed,
  readInvitationRequest,
} from "./invitation-request";
import { assertWellFormedIdsInRequestLocale } from "./malformed-id-guard";
import { createAdminRoles, assertAdminActionAllowed } from "./admin-access";
import {
  isGuardedAdminPath,
  requestedRoleOf,
  roleFromStored,
  targetRoleOf,
} from "./admin-guard";
import { isRedisConfigured } from "@/shared/lib/redis/client";
import {
  AUTH_RATE_LIMIT_RULES,
  createSharedRateLimitStorage,
} from "./rate-limit-config";
import {
  EMAIL_VERIFICATION_EXPIRES_IN_SECONDS,
  sendVerificationEmailUnlessVerified,
  type SendCoreMail,
} from "./email-verification";
import { assertCreatedUserPasswordLength } from "./created-user-password";
import { assertPasswordPathAllowed } from "./password-switch";
import { USER_ROLES } from "./roles";
import { resolveAuthSettings } from "@/shared/lib/modules/gato-config-auth";
import { requiresAuthoritativeSession, SESSION_EXPIRED } from "./session-gate";
import {
  assertGlobalAdmin,
  requiresGlobalAdminInSingleOrg,
} from "./single-org-guard";
import { emitPasswordReset, eventsPlugin } from "./events-plugin";
import { impersonationPlugin } from "./impersonation-plugin";
import { recordImpersonation } from "./impersonation-emit";
import { orgRoleGuardPlugin } from "./org-role-guard-plugin";
import { joinUndeclaredInvitationRoleAsMember } from "./invitation-role";
import { betterAuthOrganizationRoles } from "./organization-access";
import { roleCatalog } from "./project-roles";
import { profileRulesPlugin, withCheckedProfile } from "./profile-rules-plugin";
import { buildSyntheticUser } from "./synthetic-user";
import { assertProfileUpdateNotFromHttp } from "./profile-update-path";
import { readImpersonationStart } from "./impersonation-start-scope";
import { ACCOUNT_OPTIONS, WITHOUT_ID_TOKEN } from "./account-linking";
import { configuredSocialProviders } from "./social-provider-credentials";
import { buildSocialProviders } from "./social-providers";
import { beforeSocialSignIn } from "./social-sign-in-hook";
import {
  assertSocialSessionAllowed,
  validateSocialUserInfo,
} from "./superadmin-social";
import { refuseUnverifiedSocialSignup } from "./unverified-social-signup";
import { socialProviderEnvNames } from "@/shared/lib/modules/gato-config-auth";
import {
  assertEmailSignupAdmitted,
  SIGNUP_FIELDS_CONTEXT_KEY,
  userCreateAfter,
  userCreateBefore,
} from "./user-create-hooks";
import { isInviteSignup } from "./invite-signup-scope";
import {
  hasRequiredSignupField,
  validatedSignupFields,
} from "./signup-field-validation";
import { assertSignupFieldDefinitions } from "@/shared/lib/modules/signup-fields";
import {
  assertPasswordChangeSessionAlive,
  cleanUpAfterPasswordReset,
  cleanUpAfterPasswordStored,
  cleanUpAfterSessionReplaced,
  keepPasswordChangeSession,
} from "./password-change-cleanup";
import { magicLinkPlugins } from "./magic-link";
import {
  MAGIC_LINK_REQUEST_PATH,
  MAGIC_LINK_VERIFY_PATH,
} from "./magic-link-paths";
import { withMagicLinkSignupName } from "./magic-link-request";
import { magicLinkVerifyErrorLocation } from "./magic-link-verify-error";
import { magicLinkLandingRedirect } from "./magic-link-verify-origin";
import { CLOSED_TWO_FACTOR_PATHS, twoFactorPlugins } from "./two-factor";
import { refuseLinkWithoutSecondFactor } from "./two-factor-social-link";
import { secondFactorMagicLinkRedirect } from "./two-factor-magic-link";
import {
  assertSecondFactorPath,
  confirmSecondFactorAfterInsert,
  PASSWORD_SIGN_IN_PATH,
  readSecondFactorOn,
  replacesTwoFactorSession,
  startsNewVisit,
} from "./two-factor-session-guard";
import { removeFactorBeforeDisable } from "./two-factor-undo";
import {
  assertPasswordNotUnlinked,
  UNLINK_ACCOUNT_PATH,
} from "./two-factor-unlink";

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

async function requireAuthoritativeSession(ctx: GenericEndpointContext) {
  const session = await getAuthoritativeSessionFromCtx(ctx);
  if (!session) {
    throw new APIError("UNAUTHORIZED", {
      code: SESSION_EXPIRED,
      message: "Session expired",
    });
  }
  return session;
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

const sendCoreMail: SendCoreMail = async (request, send) => {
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
};

const PROVIDER_ID_PARAM = ":id";

function pathWithProviderId(path: string, params: unknown): string {
  const id = (params as { id?: unknown } | undefined)?.id;
  return typeof id === "string" ? path.replace(PROVIDER_ID_PARAM, id) : path;
}

const authSettings = resolveAuthSettings(gatoConfig);

// WHY: provider keys are not part of the parsed env schema, so a key missing there is read from the process.
function socialProviderKeys(): Record<string, string | undefined> {
  const parsed = env as unknown as Record<string, string | undefined>;
  const names = authSettings.socialProviders.flatMap(({ id }) =>
    Object.values(socialProviderEnvNames(id)),
  );
  return Object.fromEntries(
    names.map((name) => [name, parsed[name] ?? process.env[name]]),
  );
}

assertSignupFieldDefinitions(signupFieldDefinitions);

function signupFieldsOfBody(body: unknown): unknown {
  return typeof body === "object" && body !== null
    ? (body as Record<string, unknown>).signupFields
    : undefined;
}

const appUrl = env.APP_URL.replace(/\/$/, "");

const verificationRequired = authSettings.emailVerification === "required";

const validateSocialLink = validateSocialUserInfo(
  authSettings.socialSignInForSuperadmin,
);

const magicLinkOn = authSettings.magicLink !== null;

const twoFactorOn = authSettings.twoFactorEnabled;

const validateSecondFactorLink = refuseLinkWithoutSecondFactor(twoFactorOn);

function queryString(
  key: string,
  query: Record<string, unknown> = {},
): string | undefined {
  const value = query[key];
  return typeof value === "string" ? value : undefined;
}

export const auth = betterAuth({
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.APP_URL,
  database: prismaAdapter(authPrisma, {
    provider: "postgresql",
  }),
  advanced: {
    database: {
      generateId: "uuid",
    },
    disableOriginCheck: false,
  },
  disabledPaths: authSettings.twoFactorEnabled
    ? [...CLOSED_TWO_FACTOR_PATHS]
    : [],
  onAPIError: { errorURL: `${appUrl}/sign-in` },
  socialProviders: buildSocialProviders({
    settings: authSettings,
    credentials: configuredSocialProviders(authSettings, socialProviderKeys()),
    requiredSignupField: hasRequiredSignupField(signupFieldDefinitions),
  }),
  account: ACCOUNT_OPTIONS,
  user: {
    validateUserInfo: async (data, context) =>
      (await refuseUnverifiedSocialSignup(data, context)) ??
      (await validateSocialLink(data, context)) ??
      validateSecondFactorLink(data, context),
  },
  rateLimit: {
    customRules: AUTH_RATE_LIMIT_RULES,
    ...(isRedisConfigured()
      ? { customStorage: createSharedRateLimitStorage() }
      : {}),
  },
  ...(verificationRequired
    ? {
        emailVerification: {
          sendOnSignUp: true,
          sendOnSignIn: true,
          autoSignInAfterVerification: false,
          expiresIn: EMAIL_VERIFICATION_EXPIRES_IN_SECONDS,
          sendVerificationEmail: (data, request) =>
            sendVerificationEmailUnlessVerified(data, request, sendCoreMail),
        },
      }
    : {}),
  emailAndPassword: {
    enabled: true,
    autoSignIn: false,
    requireEmailVerification: verificationRequired,
    minPasswordLength: authSettings.passwordMinLength,
    maxPasswordLength: 128,
    resetPasswordTokenExpiresIn: 60 * 60 * 48,
    revokeSessionsOnPasswordReset: true,
    customSyntheticUser: ({ coreFields, additionalFields, id }) =>
      buildSyntheticUser({
        coreFields: withCheckedProfile(coreFields),
        additionalFields,
        id,
        twoFactorOn,
      }),
    async onPasswordReset({ user }) {
      await cleanUpAfterPasswordReset({
        settingOn: twoFactorOn,
        userId: user.id,
      });
      await emitPasswordReset(user.id);
    },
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
      const { newSession } = ctx.context;
      if (twoFactorOn && ctx.path === PASSWORD_SIGN_IN_PATH && newSession) {
        // WHY: better-auth reads the user before it checks the password; a factor turned on in
        // between would be missed by the plugin's hook, which runs after this one.
        newSession.user.twoFactorEnabled = await readSecondFactorOn({
          settingOn: twoFactorOn,
          userId: newSession.user.id,
        });
      }
      if (magicLinkOn && ctx.path === MAGIC_LINK_VERIFY_PATH) {
        const location = magicLinkVerifyErrorLocation({
          returned: ctx.context.returned,
          errorCallbackURL: queryString("errorCallbackURL", ctx.query),
          appUrl,
        });
        if (location !== null) {
          // WHY: a redirect thrown from an after hook keeps the endpoint's status (403 for BANNED_USER),
          // so the browser would get JSON; a Response is sent as it is.
          return new Response(null, { status: 302, headers: { location } });
        }
      }
      const stripped = withoutImpersonationReason(ctx.context.returned);
      if (stripped !== null) {
        return ctx.json(stripped);
      }
    }),
    before: createAuthMiddleware(async (ctx) => {
      assertProfileUpdateNotFromHttp(ctx.path, ctx.request);
      assertPasswordPathAllowed({
        path: ctx.path,
        request: ctx.request,
        passwordEnabled: authSettings.passwordEnabled,
      });
      assertCreatedUserPasswordLength({
        path: ctx.path,
        body: ctx.body,
        minLength: authSettings.passwordMinLength,
      });
      const invitationRequest = readInvitationRequest(ctx);
      await assertWellFormedIdsInRequestLocale(
        ctx.request,
        ctx.path,
        { ...ctx.body, ...invitationRequest?.bareIdContext.body },
        { ...ctx.query, ...invitationRequest?.bareIdContext.query },
      );
      await assertNotImpersonating(
        pathWithProviderId(ctx.path, ctx.params),
        ctx.body,
        () => getAuthoritativeSessionFromCtx(ctx),
        (url) => ctx.redirect(url),
      );
      if (magicLinkOn && ctx.path === MAGIC_LINK_VERIFY_PATH) {
        const landing = magicLinkLandingRedirect({
          request: ctx.request,
          token: queryString("token", ctx.query),
          callbackURL: queryString("callbackURL", ctx.query),
          appUrl,
          homePath: homePath(),
        });
        if (landing !== null) {
          throw ctx.redirect(landing);
        }
        const refused = twoFactorOn
          ? await secondFactorMagicLinkRedirect({
              token: queryString("token", ctx.query),
              errorCallbackURL: queryString("errorCallbackURL", ctx.query),
              appUrl,
              now: new Date(),
            })
          : null;
        if (refused !== null) {
          throw ctx.redirect(refused);
        }
        return;
      }
      if (magicLinkOn && ctx.path === MAGIC_LINK_REQUEST_PATH) {
        const named = withMagicLinkSignupName(ctx.body);
        return named === null ? undefined : { context: named };
      }
      await beforeSocialSignIn(ctx, signupFieldDefinitions);
      if (ctx.request && requiresAuthoritativeSession(ctx.path)) {
        await requireAuthoritativeSession(ctx);
      }
      if (invitationRequest !== null) {
        const { user } = await requireAuthoritativeSession(ctx);
        assertInvitationAddressConfirmed(invitationRequest.invitation, user);
        return { context: invitationRequest.bareIdContext };
      }
      if (twoFactorOn && ctx.path === UNLINK_ACCOUNT_PATH) {
        await assertPasswordNotUnlinked(ctx);
        return;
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
      if (ctx.path === "/sign-up/email") {
        await assertEmailSignupAdmitted(ctx.body);
        if (isInviteSignup()) {
          return;
        }
        const valuesByModule = validatedSignupFields({
          definitions: signupFieldDefinitions,
          values: signupFieldsOfBody(ctx.body),
        });
        return { context: { [SIGNUP_FIELDS_CONTEXT_KEY]: valuesByModule } };
      }
    }),
  },
  databaseHooks: {
    account: {
      create: { before: async () => WITHOUT_ID_TOKEN },
      update: {
        before: async (_account, context) => {
          await assertPasswordChangeSessionAlive({
            settingOn: twoFactorOn,
            context,
          });
          return WITHOUT_ID_TOKEN;
        },
        after: (account, context) =>
          cleanUpAfterPasswordStored({
            settingOn: twoFactorOn,
            context,
            userId: account.userId,
          }),
      },
    },
    user: {
      create: {
        before: userCreateBefore,
        after: userCreateAfter,
      },
      update: {
        before: (_user, context) =>
          removeFactorBeforeDisable({ settingOn: twoFactorOn, context }),
      },
    },
    session: {
      delete: {
        before: (session, context) =>
          keepPasswordChangeSession({
            settingOn: twoFactorOn,
            context,
            userId: session.userId,
          }),
      },
      update: {
        before: async (data, context) => {
          if (!(await isImpersonationSessionRequest(context))) {
            return undefined;
          }
          return { data: { ...data, expiresAt: undefined } };
        },
      },
      create: {
        before: async (session, context?: GenericEndpointContext | null) => {
          await assertSocialSessionAllowed({
            path: context?.path,
            userId: session.userId,
            allowSuperadmin: authSettings.socialSignInForSuperadmin,
          });
          await assertSecondFactorPath({
            settingOn: twoFactorOn,
            path: context?.path,
            userId: session.userId,
          });
          const start = readImpersonationStart();
          const impersonating =
            "impersonatedBy" in session && Boolean(session.impersonatedBy);
          return {
            data: {
              ...session,
              activeOrganizationId:
                typeof session.activeOrganizationId === "string"
                  ? session.activeOrganizationId
                  : await getDefaultActiveOrganizationId(session.userId),
              ...(impersonating && start
                ? { impersonationReason: start.reason }
                : {}),
            },
          };
        },
        after: async (session, context?: GenericEndpointContext | null) => {
          const twoFactorEnabled = await confirmSecondFactorAfterInsert({
            settingOn: twoFactorOn,
            path: context?.path,
            userId: session.userId,
            sessionId: session.id,
            context,
          });
          await cleanUpAfterSessionReplaced({
            context,
            userId: session.userId,
            sessionId: session.id,
          });
          const newVisit = startsNewVisit({
            path: context?.path,
            twoFactorEnabled,
            replacesSession: replacesTwoFactorSession({
              path: context?.path,
              currentOrganizationId:
                context?.context.session?.session.activeOrganizationId,
              newOrganizationId: session.activeOrganizationId,
            }),
          });
          if (newVisit) {
            await trackServiceModeEntry(session);
          }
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
    expiresIn: authSettings.sessionExpiresInSeconds,
    updateAge: authSettings.sessionUpdateAgeSeconds,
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
      // WHY: better-auth also uses a number as the default page size of member lists;
      // with a function the page stays at 100.
      membershipLimit: async () => authSettings.organizationMemberLimit,
      roles: betterAuthOrganizationRoles(roleCatalog),
      organizationHooks: {
        beforeAcceptInvitation: joinUndeclaredInvitationRoleAsMember,
        // WHY: the cascade would delete all rows in one statement, which can time out after the
        // members are already gone.
        beforeDeleteOrganization: ({ organization: { id } }) =>
          deleteOrganizationCalls(id),
      },
      schema: {
        organization: {
          additionalFields: {
            timezone: { type: "string", required: false, input: false },
          },
        },
      },
      async sendInvitationEmail(data, request) {
        await sendCoreMail(request, (_mail, _emails, locale) =>
          sendInvitationMail({
            id: data.id,
            email: data.email,
            organizationName: data.organization.name,
            inviterName: data.inviter.user.name,
            locale,
          }),
        );
      },
    }),
    orgRoleGuardPlugin,
    eventsPlugin,
    impersonationPlugin,
    ...magicLinkPlugins({ settings: authSettings, send: sendCoreMail }),
    ...twoFactorPlugins({
      settings: authSettings,
      issuer: project.name,
      send: sendCoreMail,
    }),
    ...authPlugins,
    profileRulesPlugin,
  ],
});
