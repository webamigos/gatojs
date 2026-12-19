import type { BetterAuthOptions, GenericEndpointContext } from "better-auth";
import { APIError } from "better-auth/api";
import { env } from "@/env";
import { admitSignup } from "./signup-decision";
import { oauthServerContextOf } from "./user-create-hooks";

type ValidateUserInfo = NonNullable<
  NonNullable<BetterAuthOptions["user"]>["validateUserInfo"]
>;
type UserInfoValidation = Parameters<ValidateUserInfo>[0];
type UserInfoRefusal = Awaited<ReturnType<ValidateUserInfo>>;

const EMAIL_NOT_VERIFIED: UserInfoRefusal = {
  error: "email_not_verified",
  errorDescription: "The provider has not verified this email address",
};

function isUnverifiedSocialSignup({
  user,
  source,
}: UserInfoValidation): boolean {
  return (
    source.action === "create-user" &&
    source.method === "oauth" &&
    user.emailVerified === false
  );
}

async function hasMatchingInvitationHint(
  email: string,
  context: GenericEndpointContext,
): Promise<boolean> {
  const admission = await admitSignup({
    path: context.path,
    user: { email, emailVerified: false },
    body: context.body,
    oauthServerContext: await oauthServerContextOf(context.path),
    publicSignup: env.AUTH_PUBLIC_SIGNUP,
  });
  return admission.kind === "admitted" && admission.invitationId !== null;
}

// WHY: better-auth turns an error thrown here into validation_failed, so the gate's own code is returned instead.
export async function refuseUnverifiedSocialSignup(
  data: UserInfoValidation,
  context: GenericEndpointContext,
): Promise<UserInfoRefusal> {
  if (!isUnverifiedSocialSignup(data)) {
    return undefined;
  }
  try {
    return (await hasMatchingInvitationHint(String(data.user.email), context))
      ? undefined
      : EMAIL_NOT_VERIFIED;
  } catch (error) {
    if (error instanceof APIError && error.body?.code) {
      return { error: error.body.code, errorDescription: error.body.message };
    }
    throw error;
  }
}
