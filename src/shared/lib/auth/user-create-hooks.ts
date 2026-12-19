import type { BetterAuthOptions } from "better-auth";
import { getOAuthState } from "better-auth/api";
import { readBodyString } from "@/features/auth/services/signup-gate";
import { pathMatches } from "@/features/auth/services/signup-policy";
import { applySignupMembership } from "@/features/organizations/services/signup-membership";
import { env } from "@/env";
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
import {
  readSignupMembership,
  rememberSignupMembership,
} from "./signup-membership-context";

type UserCreateHooks = NonNullable<
  NonNullable<NonNullable<BetterAuthOptions["databaseHooks"]>["user"]>["create"]
>;

const OAUTH_CALLBACK_PATH = "/callback/:id";

export async function oauthServerContextOf(
  path: string | undefined,
): Promise<unknown> {
  if (path === undefined || !pathMatches(OAUTH_CALLBACK_PATH, path)) {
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
