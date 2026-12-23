import type {
  AppliedSignupMembership,
  SignupMembership,
} from "@/features/organizations/services/signup-membership";
import { deleteUserOfFailedSignup } from "@/features/users/services/commands/account-write";
import { lockUser } from "@/features/users/services/commands/row-locks";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";

const PENDING_INVITATION_STATUS = "pending";
const ACCEPTED_INVITATION_STATUS = "accepted";

type TransactionClient = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

async function hasMembership(
  tx: TransactionClient,
  userId: string,
): Promise<boolean> {
  const memberships = await withoutTenantScope(
    "auth: a refused sign-up keeps a user who belongs to another organization",
    () => tx.member.count({ where: { userId } }),
  );
  return memberships > 0;
}

async function undoInTransaction(
  userId: string,
  undoMembership?: (tx: TransactionClient) => Promise<void>,
): Promise<void> {
  try {
    await prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);
      await undoMembership?.(tx);
      if (!(await hasMembership(tx, userId))) {
        await deleteUserOfFailedSignup(tx, userId);
      }
    });
  } catch (error) {
    logger.error("[AUTH] Failed sign-up could not be undone", {
      userId,
      err: error instanceof Error ? error.name : "unknown",
    });
  }
}

// WHY: the membership was never written, and the invitation keeps the status it got in the meantime.
export async function undoSignupWithoutMembership(
  userId: string,
): Promise<void> {
  await undoInTransaction(userId);
}

// WHY: better-auth runs userCreateAfter once the user row has committed, so a failed
// sign-up is undone by hand: the created organization or membership, an accepted invitation,
// and the user unless they joined another organization in the meantime.
export async function undoSignup(input: {
  userId: string;
  membership: SignupMembership;
  applied: AppliedSignupMembership;
}): Promise<void> {
  const { userId, membership, applied } = input;
  await undoInTransaction(userId, async (tx) => {
    if (membership.action === "join") {
      if (membership.invitationId) {
        await tx.invitation.updateMany({
          where: {
            id: membership.invitationId,
            organizationId: membership.organizationId,
            status: ACCEPTED_INVITATION_STATUS,
          },
          data: { status: PENDING_INVITATION_STATUS },
        });
      }
      await tx.member.deleteMany({
        where: { organizationId: membership.organizationId, userId },
      });
    }
    if (membership.action === "create") {
      await tx.organization.delete({ where: { id: applied.organizationId } });
    }
  });
}
