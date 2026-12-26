import { readInvitationLinkValue } from "@/shared/lib/auth/invitation-link-value";
import { sameEmail } from "@/shared/lib/email-filter";
import { prisma } from "@/shared/lib/prisma";

export async function hasJoinedByInvitation(input: {
  linkValue: string;
  userId: string;
  email: string;
}): Promise<boolean> {
  const link = readInvitationLinkValue(input.linkValue);
  if (link === null) {
    return false;
  }
  const invitation = await prisma.invitation.findFirst({
    where: {
      id: link.id,
      status: "accepted",
      email: sameEmail(input.email),
      organization: { members: { some: { userId: input.userId } } },
    },
    select: { id: true },
  });
  return invitation !== null;
}
