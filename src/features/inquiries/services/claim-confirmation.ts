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
  throw new Error("not implemented");
}
