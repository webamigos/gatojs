import { sameEmail } from "@/shared/lib/email-filter";
import { prisma } from "@/shared/lib/prisma";
import { readInvitationLinkValue } from "./invitation-link-value";
import { magicLinkTokenDigest } from "./magic-link-preview";
import { nextDestination } from "./safe-next-path";

const INVITATION_PAGE = "/accept-invitation/";

const HINT_PREFIX = "magic-link-invitation:";

export function invitationIdFromNext(next: string): string | null {
  const { path } = nextDestination(next, "");
  if (!path.startsWith(INVITATION_PAGE)) {
    return null;
  }
  return (
    readInvitationLinkValue(path.slice(INVITATION_PAGE.length))?.id ?? null
  );
}

export function magicLinkInvitationHintIdentifier(token: string): string {
  return `${HINT_PREFIX}${magicLinkTokenDigest(token)}`;
}

export async function findHintableInvitation(input: {
  invitationId: string;
  email: string;
  now: Date;
}): Promise<string | null> {
  const invitation = await prisma.invitation.findFirst({
    where: {
      id: input.invitationId,
      email: sameEmail(input.email),
      status: "pending",
      expiresAt: { gt: input.now },
    },
    select: { id: true },
  });
  return invitation?.id ?? null;
}

export async function storeMagicLinkInvitationHint(input: {
  token: string;
  invitationId: string;
  expiresAt: Date;
}): Promise<void> {
  await prisma.verification.create({
    data: {
      identifier: magicLinkInvitationHintIdentifier(input.token),
      value: input.invitationId,
      expiresAt: input.expiresAt,
    },
  });
}

export async function readMagicLinkInvitationHint(
  token: string,
  now: Date,
): Promise<string | null> {
  const row = await prisma.verification.findFirst({
    where: {
      identifier: magicLinkInvitationHintIdentifier(token),
      expiresAt: { gt: now },
    },
    select: { value: true },
  });
  return row?.value ?? null;
}
