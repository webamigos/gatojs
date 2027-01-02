import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { SAVED_AT } from "./contacts-fixture";

export async function seedEntry(
  organizationId: string,
  fields: Partial<Prisma.ContactEntryUncheckedCreateInput>,
): Promise<string> {
  const { id } = await withoutTenantScope("test seed", () =>
    prisma.contactEntry.create({
      data: {
        kind: "note",
        text: "Asked for a quote",
        occurredAt: SAVED_AT,
        authorName: "marek",
        createdAt: SAVED_AT,
        updatedAt: SAVED_AT,
        ...fields,
        organizationId,
      },
      select: { id: true },
    }),
  );
  return id;
}

export function storedEntry(id: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.contactEntry.findFirst({ where: { id } }),
  );
}

export function storedEntries(organizationId: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.contactEntry.findMany({
      where: { organizationId },
      orderBy: { text: "asc" },
    }),
  );
}

export async function textsAbout(personId: string): Promise<string[]> {
  const rows = await withoutTenantScope("test assertion", () =>
    prisma.contactEntry.findMany({
      where: { personId },
      select: { text: true },
      orderBy: { text: "asc" },
    }),
  );
  return rows.map(({ text }) => text);
}
