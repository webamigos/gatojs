import { addOAuthServerContext, APIError } from "better-auth/api";
import type { SignupFieldEntry } from "@/shared/lib/modules/signup-fields";
import { invitationLinkFromNext } from "./invitation-link-from-next";
import {
  invitationLinkValueOf,
  readInvitationLinkValue,
} from "./invitation-link-value";
import { validatedSignupFields } from "./signup-field-validation";

export const SOCIAL_SIGN_IN_PATH = "/sign-in/social";

const ID_TOKEN_REFUSED_PATHS: readonly string[] = [
  SOCIAL_SIGN_IN_PATH,
  "/link-social",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function invitationHintOf(body: Record<string, unknown>): string | null {
  const additionalData = body.additionalData;
  const named = isRecord(additionalData)
    ? readInvitationLinkValue(additionalData.invitationId)
    : null;
  const invitation = named ?? invitationLinkFromNext(body.callbackURL);
  return invitation === null ? null : invitationLinkValueOf(invitation);
}

function signupFieldsHintOf(body: Record<string, unknown>): unknown {
  const additionalData = body.additionalData;
  return isRecord(additionalData) ? additionalData.signupFields : undefined;
}

export async function beforeSocialSignIn(
  ctx: { path: string; body: unknown },
  signupFieldDefinitions: readonly SignupFieldEntry[] = [],
): Promise<void> {
  if (!ID_TOKEN_REFUSED_PATHS.includes(ctx.path) || !isRecord(ctx.body)) {
    return;
  }
  if (ctx.body.idToken !== undefined) {
    throw new APIError("BAD_REQUEST", {
      code: "SOCIAL_ID_TOKEN_NOT_SUPPORTED",
      message: "Sign-in with an ID token is not supported",
    });
  }
  if (ctx.path !== SOCIAL_SIGN_IN_PATH) {
    return;
  }
  if (ctx.body.requestSignUp === true) {
    const valuesByModule = validatedSignupFields({
      definitions: signupFieldDefinitions,
      values: signupFieldsHintOf(ctx.body),
    });
    await addOAuthServerContext({
      signupFields: Object.fromEntries(valuesByModule),
    });
  }
  const invitationId = invitationHintOf(ctx.body);
  if (invitationId !== null) {
    await addOAuthServerContext({ invitationId });
  }
}
