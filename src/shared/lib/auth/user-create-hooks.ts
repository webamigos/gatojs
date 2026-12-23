import type { BetterAuthOptions } from "better-auth";
import { getOAuthState } from "better-auth/api";
import { z } from "zod";
import { readBodyString } from "@/features/auth/services/signup-gate";
import {
  classifyCreationPath,
  pathMatches,
  signupDisabledError,
} from "@/features/auth/services/signup-policy";
import {
  applySignupMembership,
  invalidInvitation,
  type AppliedSignupMembership,
  type SignupMembership,
} from "@/features/organizations/services/signup-membership";
import { env } from "@/env";
import {
  gatoConfig,
  signupFieldDefinitions,
  signupHandlers,
} from "@/server-registry.generated";
import { Prisma } from "@/generated/prisma/client";
import { emitEvent } from "@/shared/lib/events";
import { resolveAuthSettings } from "@/shared/lib/modules/gato-config-auth";
import { runForOrganization } from "@/shared/lib/tenant-scope";
import {
  isInviteSignup,
  recordInviteSignupMember,
} from "./invite-signup-scope";
import {
  admitSignup,
  decideSignup,
  EMAIL_SIGNUP_PATH,
} from "./signup-decision";
import { signupEvents } from "./signup-events";
import { readMagicLinkInvitationHint } from "./magic-link-invitation-hint";
import { MAGIC_LINK_VERIFY_PATH } from "./magic-link-paths";
import { hasRequiredSignupField } from "./signup-field-validation";
import {
  isSignupHandlerFailure,
  runSignupHandlers,
  type SignupMethod,
} from "./signup-handlers";
import {
  readSignupMembership,
  rememberSignupMembership,
} from "./signup-membership-context";
import { undoSignup, undoSignupWithoutMembership } from "./signup-undo";

type UserCreateHooks = NonNullable<
  NonNullable<NonNullable<BetterAuthOptions["databaseHooks"]>["user"]>["create"]
>;

const OAUTH_CALLBACK_PATH = "/callback/:id";

const { twoFactorEnabled } = resolveAuthSettings(gatoConfig);

export const SIGNUP_FIELDS_CONTEXT_KEY = "signupFields";

const valuesByModuleSchema = z.record(
  z.string(),
  z.record(z.string(), z.unknown()),
);

type ValuesByModule = Map<string, Record<string, unknown>>;

function valuesByModuleOf(value: unknown): ValuesByModule {
  if (value instanceof Map) {
    return value as ValuesByModule;
  }
  const parsed = valuesByModuleSchema.safeParse(value);
  return parsed.success ? new Map(Object.entries(parsed.data)) : new Map();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isOAuthCallback(path: string | undefined): path is string {
  return path !== undefined && pathMatches(OAUTH_CALLBACK_PATH, path);
}

type EndpointContext = Parameters<NonNullable<UserCreateHooks["after"]>>[1];

async function signupValuesOf(
  path: string | undefined,
  context: EndpointContext,
): Promise<ValuesByModule> {
  if (isOAuthCallback(path)) {
    const serverContext = await oauthServerContextOf(path);
    return valuesByModuleOf(
      isRecord(serverContext)
        ? serverContext[SIGNUP_FIELDS_CONTEXT_KEY]
        : undefined,
    );
  }
  return valuesByModuleOf(
    (context as Record<string, unknown> | null | undefined)?.[
      SIGNUP_FIELDS_CONTEXT_KEY
    ],
  );
}

function signupMethodOf(
  path: string | undefined,
  context: EndpointContext,
): SignupMethod {
  if (isOAuthCallback(path)) {
    return { kind: "social", providerId: context?.params?.id as string };
  }
  if (path === MAGIC_LINK_VERIFY_PATH) {
    return { kind: "magic-link" };
  }
  return { kind: "password" };
}

async function magicLinkInvitationIdOf(
  path: string | undefined,
  context: EndpointContext,
): Promise<string | null> {
  if (path !== MAGIC_LINK_VERIFY_PATH) {
    return null;
  }
  const token: unknown = context?.query?.token;
  return typeof token === "string"
    ? readMagicLinkInvitationHint(token, new Date())
    : null;
}

function requiresSignupFields(path: string | undefined): boolean {
  return (
    hasRequiredSignupField(signupFieldDefinitions) &&
    classifyCreationPath(path) === "self-service" &&
    path !== EMAIL_SIGNUP_PATH &&
    !isOAuthCallback(path)
  );
}

export async function oauthServerContextOf(
  path: string | undefined,
): Promise<unknown> {
  if (!isOAuthCallback(path)) {
    return null;
  }
  const state = await getOAuthState();
  return state?.serverContext ?? null;
}

// WHY: with autoSignIn off, better-auth answers a 403 thrown while creating the user on /sign-up/email
// with a fake success (its duplicate-email disguise), so the form would never see the refusal.
export async function assertEmailSignupAdmitted(body: unknown): Promise<void> {
  const email = readBodyString(body, "email");
  if (email === undefined) {
    return;
  }
  await admitSignup({
    path: EMAIL_SIGNUP_PATH,
    user: { email, emailVerified: false },
    body,
    oauthServerContext: null,
    publicSignup: env.AUTH_PUBLIC_SIGNUP,
  });
}

export const userCreateBefore: NonNullable<UserCreateHooks["before"]> = async (
  user,
  context,
) => {
  const path = context?.path;
  if (requiresSignupFields(path)) {
    throw signupDisabledError();
  }
  const decision = await decideSignup({
    path,
    user: {
      email: user.email,
      name: user.name,
      emailVerified: user.emailVerified,
    },
    body: context?.body,
    oauthServerContext: await oauthServerContextOf(path),
    magicLinkInvitationId: await magicLinkInvitationIdOf(path, context),
    publicSignup: env.AUTH_PUBLIC_SIGNUP,
    multiOrg: env.MULTI_ORG,
  });
  if (context && decision.kind === "proceed") {
    rememberSignupMembership(context, decision.membership);
  }
  // WHY: a new user has no enrolment, so a flag set by an admin request or a project hook would lock them out.
  const withoutFactor = twoFactorEnabled ? { twoFactorEnabled: false } : {};
  if (isInviteSignup()) {
    return { data: { ...user, emailVerified: true, ...withoutFactor } };
  }
  return twoFactorEnabled ? { data: withoutFactor } : undefined;
};

async function applyInOwnOrganization(
  userId: string,
  membership: SignupMembership,
): Promise<AppliedSignupMembership> {
  const apply = () => applySignupMembership(userId, membership);
  return membership.action === "join"
    ? runForOrganization(
        membership.organizationId,
        "auth: a sign-up membership belongs to the organization it joins",
        apply,
      )
    : apply();
}

function isInvitationNoLongerPending(
  error: unknown,
  membership: SignupMembership,
): boolean {
  return (
    membership.invitationId !== undefined &&
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2025"
  );
}

async function applyOrRefuse(
  userId: string,
  membership: SignupMembership,
): Promise<AppliedSignupMembership> {
  try {
    return await applyInOwnOrganization(userId, membership);
  } catch (error) {
    if (!isInvitationNoLongerPending(error, membership)) {
      throw error;
    }
    await undoSignupWithoutMembership(userId);
    throw invalidInvitation();
  }
}

export const userCreateAfter: NonNullable<UserCreateHooks["after"]> = async (
  user,
  context,
) => {
  const membership = readSignupMembership(context);
  if (!membership) {
    return;
  }
  const applied = await applyOrRefuse(user.id, membership);
  if (isInviteSignup()) {
    recordInviteSignupMember(applied.memberId);
    return;
  }
  const path = context?.path;
  try {
    await runSignupHandlers({
      handlers: signupHandlers,
      valuesByModule: await signupValuesOf(path, context),
      base: {
        userId: user.id,
        organizationId: applied.organizationId,
        method: signupMethodOf(path, context),
        invitationId:
          membership.action === "join"
            ? (membership.invitationId ?? null)
            : null,
      },
    });
  } catch (error) {
    if (isSignupHandlerFailure(error)) {
      await runForOrganization(
        applied.organizationId,
        "auth: a failed sign-up is undone in the organization it joined or created",
        () => undoSignup({ userId: user.id, membership, applied }),
      );
    }
    throw error;
  }
  const emits = signupEvents({
    userId: user.id,
    email: user.email,
    membership,
    applied,
  });
  for (const emit of emits) {
    await runForOrganization(
      emit.origin.organizationId,
      "auth: a sign-up event belongs to the organization of the new member",
      () => emitEvent(emit.origin, emit.name, emit.payload),
    );
  }
};
