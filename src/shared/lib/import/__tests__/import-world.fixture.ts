import { z } from "zod";
import { prisma } from "@/shared/lib/prisma";
import { createInvitation, createUser } from "@/test/integration/database";
import { defineImport, defineImportStep } from "../define-import";

export const ORG_A = "0190a000-0000-7000-8000-00000000a001";
export const ORG_B = "0190a000-0000-7000-8000-00000000b001";

const FINISHED_AT = new Date("2024-03-01T08:00:00.000Z");

export interface ImportWorld {
  anna: string;
  olga: string;
  marek: string;
  celina: string;
}

async function seedOrganization(
  id: string,
  slug: string,
  members: { userId: string; role: string }[],
): Promise<void> {
  await prisma.organization.create({
    data: { id, name: slug, slug, members: { create: members } },
  });
}

export async function seedImportWorld(): Promise<ImportWorld> {
  const anna = await createUser({ email: "anna@example.com" });
  const olga = await createUser({ email: "olga@example.com" });
  const marek = await createUser({ email: "marek@example.com" });
  const celina = await createUser({ email: "celina@example.com" });
  await seedOrganization(ORG_A, "acme", [
    { userId: anna.id, role: "owner" },
    { userId: olga.id, role: "admin" },
    { userId: marek.id, role: "member" },
  ]);
  await seedOrganization(ORG_B, "beta", [{ userId: celina.id, role: "owner" }]);
  await prisma.organizationModuleSetup.create({
    data: {
      organizationId: ORG_B,
      moduleKey: "first",
      moduleVersion: "1.0.0",
      finishedAt: FINISHED_AT,
    },
  });
  await createInvitation({
    organizationId: ORG_B,
    inviterId: celina.id,
    email: "invited@example.com",
    expiresAt: new Date("2027-01-01T00:00:00.000Z"),
  });
  return {
    anna: anna.id,
    olga: olga.id,
    marek: marek.id,
    celina: celina.id,
  };
}

export const setupRow = z.object({
  id: z.string(),
  title: z.string().min(1).max(40),
  finishedAt: z.coerce.date(),
});

export const setupsStep = defineImportStep({
  name: "setups",
  row: setupRow,
  write: async (tx, row, ctx) => {
    const id = ctx.id("setup", row.id);
    const existing = await tx.organizationModuleSetup.findFirst({
      where: { id, organizationId: ctx.organizationId },
      select: { id: true },
    });
    if (existing) {
      return "skipped";
    }
    await tx.organizationModuleSetup.create({
      data: {
        id,
        organizationId: ctx.organizationId,
        moduleKey: row.title,
        moduleVersion: "1.0.0",
        finishedAt: row.finishedAt,
      },
    });
    return "created";
  },
});

export const setupsImport = defineImport({
  key: "old-app",
  steps: [setupsStep],
});

export const THREE_ROWS = [
  { id: "17", title: "first", finishedAt: "2024-03-01T08:00:00.000Z" },
  { id: "18", title: "second", finishedAt: "2024-03-02T08:00:00.000Z" },
  { id: "19", title: "third", finishedAt: "2024-03-03T08:00:00.000Z" },
];

export const SAME_TITLE_IN_ROW_2 = [
  THREE_ROWS[0],
  { ...THREE_ROWS[1], title: "first" },
  THREE_ROWS[2],
];

export async function setupsOf(organizationId: string) {
  return prisma.organizationModuleSetup.findMany({
    where: { organizationId },
    orderBy: { finishedAt: "asc" },
    select: { id: true, moduleKey: true, finishedAt: true },
  });
}

export async function setupTitlesOf(organizationId: string): Promise<string[]> {
  const rows = await setupsOf(organizationId);
  return rows.map(({ moduleKey }) => moduleKey);
}
