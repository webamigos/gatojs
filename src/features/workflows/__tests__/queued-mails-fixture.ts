import { prisma } from "@/shared/lib/prisma";
import { QUEUED_MAIL, type QueuedMail } from "./digest-registry-fixture";

export async function takeMails(): Promise<QueuedMail[]> {
  const where = { identifier: QUEUED_MAIL };
  const rows = await prisma.verification.findMany({ where });
  await prisma.verification.deleteMany({ where });
  return rows
    .map(({ value }) => JSON.parse(value) as QueuedMail)
    .toSorted((one, other) => one.to.localeCompare(other.to));
}
