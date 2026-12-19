import type { BetterAuthOptions } from "better-auth";
import { getOAuthState } from "better-auth/api";
import { z } from "zod";
import { readBodyString } from "@/features/auth/services/signup-gate";
import { pathMatches } from "@/features/auth/services/signup-policy";
import { applySignupMembership } from "@/features/organizations/services/signup-membership";
import { env } from "@/env";
import { signupHandlers } from "@/server-registry.generated";
import { emitEvent } from "@/shared/lib/events";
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
import { runSignupHandlers, type SignupMethod } from "./signup-handlers";
import {
  readSignupMembership,
  rememberSignupMembership,
} from "./signup-membership-context";

type UserCreateHooks = NonNullable<
  NonNullable<NonNullable<BetterAuthOptions["databaseHooks"]>["user"]>["create"]
>;

const OAUTH_CALLBACK_PATH = "/callback/:id";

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

async function signupValuesOf(context: unknown): Promise<ValuesByModule> {
  if (!isRecord(context)) {
    return new Map();
  }
  const path = typeof context.path === "string" ? context.path : undefined;
  if (isOAuthCallback(path)) {
    const serverContext = await oauthServerContextOf(path);
    return valuesByModuleOf(
      isRecord(serverContext)
        ? serverContext[SIGNUP_FIELDS_CONTEXT_KEY]
        : undefined,
    );
  }
  return valuesByModuleOf(context[SIGNUP_FIELDS_CONTEXT_KEY]);
}

function signupMethodOf(context: unknown): SignupMethod {
  if (!isRecord(context) || typeof context.path !== "string") {
    return { kind: "password" };
  }
  if (!isOAuthCallback(context.path)) {
    return { kind: "password" };
  }
  const params = isRecord(context.params) ? context.params : {};
  const providerId = typeof params.id === "string" ? params.id : "";
  return { kind: "social", providerId };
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
  const decision = await decideSignup({
    path,
    user: {
      email: user.email,
      name: user.name,
      emailVerified: user.emailVerified,
    },
    body: context?.body,
    oauthServerContext: await oauthServerContextOf(path),
    publicSignup: env.AUTH_PUBLIC_SIGNUP,
    multiOrg: env.MULTI_ORG,
  });
  if (context && decision.kind === "proceed") {
    rememberSignupMembership(context, decision.membership);
  }
  return isInviteSignup()
    ? { data: { ...user, emailVerified: true } }
    : undefined;
};

export const userCreateAfter: NonNullable<UserCreateHooks["after"]> = async (
  user,
  context,
) => {
  const membership = readSignupMembership(context);
  if (!membership) {
    return;
  }
  const applied = await applySignupMembership(user.id, membership);
  if (isInviteSignup()) {
    recordInviteSignupMember(applied.memberId);
    return;
  }
  await runSignupHandlers({
    handlers: signupHandlers,
    valuesByModule: await signupValuesOf(context),
    base: {
      userId: user.id,
      organizationId: applied.organizationId,
      method: signupMethodOf(context),
      invitationId:
        membership.action === "join" ? (membership.invitationId ?? null) : null,
    },
  });
  const emits = signupEvents({
    userId: user.id,
    email: user.email,
    membership,
    applied,
  });
  for (const emit of emits) {
    await emitEvent(emit.origin, emit.name, emit.payload);
  }
};
