import { env } from "@/env";
import { signupFieldDefinitions } from "@/server-registry.generated";
import { sameEmail } from "@/shared/lib/email-filter";
import { prisma } from "@/shared/lib/prisma";
import { hasRequiredSignupField } from "./signup-field-validation";

export interface MagicLinkEligibilityInput {
  user: { banned: boolean | null; banExpires: Date | null } | null;
  hasPendingInvitation: boolean;
  publicSignup: boolean;
  requiredSignupField: boolean;
  now: Date;
}

function isBanned(
  user: NonNullable<MagicLinkEligibilityInput["user"]>,
  now: Date,
): boolean {
  if (user.banned !== true) {
    return false;
  }
  return user.banExpires === null || user.banExpires.getTime() >= now.getTime();
}

export function isMagicLinkEligible(input: MagicLinkEligibilityInput): boolean {
  if (input.user !== null) {
    return !isBanned(input.user, input.now);
  }
  if (input.requiredSignupField) {
    return false;
  }
  return input.publicSignup || input.hasPendingInvitation;
}

export async function loadMagicLinkEligibility(
  email: string,
  now: Date,
): Promise<boolean> {
  const [user, invitation] = await Promise.all([
    prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      select: { banned: true, banExpires: true },
    }),
    prisma.invitation.findFirst({
      where: {
        email: sameEmail(email),
        status: "pending",
        expiresAt: { gt: now },
      },
      select: { id: true },
    }),
  ]);
  return isMagicLinkEligible({
    user,
    hasPendingInvitation: invitation !== null,
    publicSignup: env.AUTH_PUBLIC_SIGNUP,
    requiredSignupField: hasRequiredSignupField(signupFieldDefinitions),
    now,
  });
}
