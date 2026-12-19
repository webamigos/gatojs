import { addOAuthServerContext, APIError } from "better-auth/api";
import { idSchema } from "@/shared/lib/ids";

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
  if (!isRecord(additionalData)) {
    return null;
  }
  const parsed = idSchema.safeParse(additionalData.invitationId);
  return parsed.success ? parsed.data : null;
}

export async function beforeSocialSignIn(ctx: {
  path: string;
  body: unknown;
}): Promise<void> {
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
  const invitationId = invitationHintOf(ctx.body);
  if (invitationId !== null) {
    await addOAuthServerContext({ invitationId });
  }
}
