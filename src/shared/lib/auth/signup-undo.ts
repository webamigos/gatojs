import type {
  AppliedSignupMembership,
  SignupMembership,
} from "@/features/organizations/services/signup-membership";
import { deleteUserOfFailedSignup } from "@/features/users/services/commands/account-write";
import { lockUser } from "@/features/users/services/commands/row-locks";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";

const PENDING_INVITATION_STATUS = "pending";

// WHY: better-auth runs userCreateAfter once the user row has committed, so a failed
// sign-up is undone by hand: the created organization, the user and an accepted invitation.
export async function undoSignup(input: {
  userId: string;
  membership: SignupMembership;
  applied: AppliedSignupMembership;
}): Promise<void> {
  const { userId, membership, applied } = input;
  try {
    await prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);
      if (membership.action === "join" && membership.invitationId) {
        await tx.invitation.updateMany({
          where: {
            id: membership.invitationId,
            organizationId: membership.organizationId,
          },
          data: { status: PENDING_INVITATION_STATUS },
        });
      }
      if (membership.action === "create") {
        await tx.organization.delete({ where: { id: applied.organizationId } });
      }
      await deleteUserOfFailedSignup(tx, userId);
    });
  } catch (error) {
    logger.error("[AUTH] Failed sign-up could not be undone", {
      userId,
      err: error instanceof Error ? error.name : "unknown",
    });
  }
}
