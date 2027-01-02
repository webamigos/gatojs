import { prisma } from "@/shared/lib/prisma";

// WHY: a note is free text and can hold anything about the person, so it goes too.
export async function forgetPerson({
  organizationId,
  personId,
}: {
  organizationId: string;
  personId: string;
}): Promise<void> {
  await prisma.inquiry.updateMany({
    where: { organizationId, personId },
    data: {
      name: null,
      email: null,
      phone: null,
      company: null,
      message: null,
      note: null,
    },
  });
}
