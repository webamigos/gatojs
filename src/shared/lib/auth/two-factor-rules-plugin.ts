import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { TWO_FACTOR_ERROR_CODES } from "better-auth/plugins";
import { prisma } from "@/shared/lib/prisma";
import { runAsOnlyAttempt } from "./two-factor-attempt";
import { reserveTotpCode } from "./two-factor-code-use";
import {
  TWO_FACTOR_DISABLE_PATH,
  TWO_FACTOR_ENABLE_PATH,
  VERIFY_BACKUP_CODE_PATH,
  VERIFY_TOTP_PATH,
} from "./two-factor-paths";
import { sessionEnded } from "./password-change-cleanup";
import { removeRefusedSession } from "./two-factor-session-guard";
import { forgetTrustedDevice } from "./two-factor-trusted-device";
import {
  confirmFactorOrTurnOff,
  restoreFactorOnFailure,
} from "./two-factor-undo";

const CODE_PATHS: ReadonlySet<string> = new Set([
  VERIFY_TOTP_PATH,
  VERIFY_BACKUP_CODE_PATH,
]);

const SESSION_ATTEMPT_PATHS: ReadonlySet<string> = new Set([
  TWO_FACTOR_ENABLE_PATH,
  TWO_FACTOR_DISABLE_PATH,
]);

const SIGN_IN_PREFIX = "/sign-in/";
const CHALLENGE_COOKIE = "two_factor";
const TOTP_CODE = /^\d{6}$/;

const ATTEMPT_KEY = "twoFactorAttempt";

interface TwoFactorAttempt {
  userId: string;
  signedIn: boolean;
}

type AttemptContext = Pick<
  GenericEndpointContext,
  "body" | "context" | "headers" | "request"
> & {
  [ATTEMPT_KEY]?: TwoFactorAttempt;
};

type PluginEndpoint = NonNullable<BetterAuthPlugin["endpoints"]>[string];

function notPending(): APIError {
  return new APIError("FORBIDDEN", {
    code: "TWO_FACTOR_NOT_PENDING",
    message: "No sign-in is waiting for a code",
  });
}

function emailNotVerified(): APIError {
  return new APIError("FORBIDDEN", {
    code: "TWO_FACTOR_EMAIL_NOT_VERIFIED",
    message: "Confirm your email address first",
  });
}

function passwordMissing(): APIError {
  return new APIError("FORBIDDEN", {
    code: "TWO_FACTOR_PASSWORD_MISSING",
    message: "Set a password first",
  });
}

// WHY: getAuthoritativeSessionFromCtx answers null also when the read fails, and the endpoint
// could then read the session itself and skip these rules; findSession throws instead.
async function storedSessionUserId(
  ctx: GenericEndpointContext,
): Promise<string | null> {
  const token = await ctx.getSignedCookie(
    ctx.context.authCookies.sessionToken.name,
    ctx.context.secret,
  );
  if (!token) {
    return null;
  }
  const stored = await ctx.context.internalAdapter.findSession(token);
  return stored !== null && stored.session.expiresAt >= new Date()
    ? stored.session.userId
    : null;
}

async function challengedUserId(
  ctx: GenericEndpointContext,
): Promise<string | null> {
  const identifier = await ctx.getSignedCookie(
    ctx.context.createAuthCookie(CHALLENGE_COOKIE).name,
    ctx.context.secret,
  );
  if (!identifier) {
    return null;
  }
  const challenge =
    await ctx.context.internalAdapter.findVerificationValue(identifier);
  return challenge !== null && challenge.expiresAt > new Date()
    ? challenge.value
    : null;
}

async function assertEmailVerified(userId: string): Promise<void> {
  const { emailVerified } = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { emailVerified: true },
  });
  if (!emailVerified) {
    throw emailNotVerified();
  }
}

async function assertHasPassword(userId: string): Promise<void> {
  const account = await prisma.account.findFirst({
    where: { userId, providerId: "credential", password: { not: null } },
    select: { id: true },
  });
  if (account === null) {
    throw passwordMissing();
  }
}

async function storedFactorFlag(userId: string): Promise<boolean> {
  const { twoFactorEnabled } = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { twoFactorEnabled: true },
  });
  return twoFactorEnabled === true;
}

async function assertFactorOff(userId: string): Promise<void> {
  if (await storedFactorFlag(userId)) {
    throw APIError.from(
      "BAD_REQUEST",
      TWO_FACTOR_ERROR_CODES.TOTP_ALREADY_ENABLED,
    );
  }
}

async function assertEnrolmentPending(
  path: string,
  userId: string,
): Promise<void> {
  if (path !== VERIFY_TOTP_PATH || (await storedFactorFlag(userId))) {
    throw notPending();
  }
  await assertEmailVerified(userId);
  await assertHasPassword(userId);
}

async function assertCodeUnused(
  ctx: AttemptContext,
  userId: string,
): Promise<void> {
  const code = (ctx.body as { code?: unknown }).code;
  if (typeof code !== "string" || !TOTP_CODE.test(code)) {
    return;
  }
  const reserved = await reserveTotpCode(ctx.context.internalAdapter, {
    userId,
    code,
    now: new Date(),
  });
  if (!reserved) {
    throw APIError.from("UNAUTHORIZED", TWO_FACTOR_ERROR_CODES.INVALID_CODE);
  }
}

// WHY: while the factor is locked the answer never depends on the code, so it needs no turn;
// better-auth checks the lock again inside the attempt.
async function assertNotLocked(userId: string): Promise<void> {
  const factor = await prisma.twoFactor.findUnique({
    where: { userId },
    select: { lockedUntil: true },
  });
  if (factor?.lockedUntil && factor.lockedUntil > new Date()) {
    throw APIError.from(
      "TOO_MANY_REQUESTS",
      TWO_FACTOR_ERROR_CODES.ACCOUNT_TEMPORARILY_LOCKED,
    );
  }
}

async function assertAttemptAllowed(
  path: string,
  ctx: AttemptContext,
  { userId, signedIn }: TwoFactorAttempt,
): Promise<void> {
  if (path === TWO_FACTOR_ENABLE_PATH) {
    await assertFactorOff(userId);
    return;
  }
  if (path === TWO_FACTOR_DISABLE_PATH) {
    return;
  }
  if (signedIn) {
    await assertEnrolmentPending(path, userId);
  }
  if (path === VERIFY_TOTP_PATH) {
    await assertCodeUnused(ctx, userId);
  }
}

function isAttemptPath(path: string | undefined): path is string {
  return (
    path !== undefined &&
    (SESSION_ATTEMPT_PATHS.has(path) || CODE_PATHS.has(path))
  );
}

// WHY: better-auth reads the session again and falls back to the waiting sign-in, which can belong
// to another user than the one whose attempt was taken and whose code was reserved.
function withOneIdentity(
  ctx: AttemptContext,
  { signedIn }: TwoFactorAttempt,
): AttemptContext {
  const { authCookies, createAuthCookie } = ctx.context;
  const unused = signedIn
    ? createAuthCookie(CHALLENGE_COOKIE).name
    : authCookies.sessionToken.name;
  const headers = new Headers(ctx.headers ?? ctx.request?.headers);
  const kept = (headers.get("cookie") ?? "")
    .split(";")
    .filter((pair) => pair.split("=", 1)[0]?.trim() !== unused);
  headers.set("cookie", kept.join(";"));
  return { ...ctx, headers };
}

const refuseEndedEnrolment = createAuthMiddleware(async (ctx) => {
  const { newSession } = ctx.context;
  if (newSession) {
    await removeRefusedSession(newSession.session.id);
    ctx.context.setNewSession(null);
  }
  throw sessionEnded(ctx);
});

function runUndoable(
  path: string,
  ctx: AttemptContext,
  { userId, signedIn }: TwoFactorAttempt,
  run: () => Promise<unknown>,
): Promise<unknown> {
  if (path === TWO_FACTOR_DISABLE_PATH) {
    return restoreFactorOnFailure(userId, ctx.context, run);
  }
  if (path === VERIFY_TOTP_PATH && signedIn) {
    return confirmFactorOrTurnOff(
      userId,
      run,
      () => refuseEndedEnrolment(ctx as never) as Promise<never>,
    );
  }
  return run();
}

function oneAttemptAtATime(endpoint: PluginEndpoint): PluginEndpoint {
  const { path } = endpoint;
  if (!isAttemptPath(path)) {
    return endpoint;
  }
  const guarded = async (ctx: AttemptContext) => {
    const attempt = ctx[ATTEMPT_KEY];
    if (attempt === undefined) {
      throw new Error(`${path} was called without its before hook`);
    }
    if (!attempt.signedIn) {
      await assertNotLocked(attempt.userId);
    }
    return runAsOnlyAttempt(attempt.userId, async () => {
      await assertAttemptAllowed(path, ctx, attempt);
      return runUndoable(path, ctx, attempt, () =>
        (endpoint as (input: AttemptContext) => Promise<unknown>)(
          withOneIdentity(ctx, attempt),
        ),
      );
    });
  };
  return Object.assign(guarded, endpoint) as unknown as PluginEndpoint;
}

// WHY: better-auth skips after hooks when an endpoint fails with anything but an APIError, so the
// attempt is taken and released around the endpoint itself.
export function withOneAttemptAtATime<P extends BetterAuthPlugin>(
  plugin: P,
): P {
  return {
    ...plugin,
    endpoints: Object.fromEntries(
      Object.entries(plugin.endpoints ?? {}).map(([name, endpoint]) => [
        name,
        oneAttemptAtATime(endpoint),
      ]),
    ),
  };
}

export const twoFactorRulesPlugin = {
  id: "gato-two-factor-rules",
  hooks: {
    before: [
      {
        matcher: (context) => context.path?.startsWith(SIGN_IN_PREFIX) === true,
        handler: createAuthMiddleware(forgetTrustedDevice),
      },
      {
        matcher: (context) =>
          context.path !== undefined && SESSION_ATTEMPT_PATHS.has(context.path),
        handler: createAuthMiddleware(async (ctx) => {
          const userId = await storedSessionUserId(ctx);
          if (userId === null) {
            throw new APIError("UNAUTHORIZED", {
              code: "UNAUTHORIZED",
              message: "Unauthorized",
            });
          }
          if (ctx.path === TWO_FACTOR_ENABLE_PATH) {
            await assertEmailVerified(userId);
          }
          const attempt: TwoFactorAttempt = { userId, signedIn: true };
          return { context: { [ATTEMPT_KEY]: attempt } };
        }),
      },
      {
        matcher: (context) =>
          context.path !== undefined && CODE_PATHS.has(context.path),
        handler: createAuthMiddleware(async (ctx) => {
          const sessionUserId = await storedSessionUserId(ctx);
          const userId = sessionUserId ?? (await challengedUserId(ctx));
          if (userId === null) {
            throw APIError.from(
              "UNAUTHORIZED",
              TWO_FACTOR_ERROR_CODES.INVALID_TWO_FACTOR_COOKIE,
            );
          }
          const attempt: TwoFactorAttempt = {
            userId,
            signedIn: sessionUserId !== null,
          };
          return {
            context: {
              body: { trustDevice: false, disableSession: false },
              [ATTEMPT_KEY]: attempt,
            },
          };
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;
