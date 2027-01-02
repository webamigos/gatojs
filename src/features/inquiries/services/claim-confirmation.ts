import { prisma } from "@/shared/lib/prisma";

const HOUR_MS = 3_600_000;

interface Confirmed {
  organizationId: string;
  inquiryId: string;
  email: string;
}

// WHY: anybody can type an address of somebody else, so one address gets one mail an hour. The mark
// comes before the check, so that two inquiries sent at once cannot both get a mail.
export async function claimConfirmation({
  organizationId,
  inquiryId,
  email,
}: Confirmed): Promise<boolean> {
  const now = new Date();
  const own = { id: inquiryId, organizationId };
  await prisma.inquiry.updateMany({
    where: own,
    data: { confirmationSentAt: now },
  });
  const earlier = await prisma.inquiry.count({
    where: {
      organizationId,
      email,
      id: { not: inquiryId },
      confirmationSentAt: { gt: new Date(now.getTime() - HOUR_MS) },
    },
  });
  if (earlier === 0) {
    return true;
  }
  await prisma.inquiry.updateMany({
    where: own,
    data: { confirmationSentAt: null },
  });
  return false;
}
