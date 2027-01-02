import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createWorld,
  SAVED_AT,
  seedCompany,
  storedCompany,
  storedNames,
  type World,
} from "./contacts-fixture";
import { seedEntry, storedEntries } from "./entries-fixture";

let world: World;

async function fill(organizationId: string, ownerId: string) {
  const { id: groupId } = await withoutTenantScope("test seed", () =>
    prisma.companyGroup.create({
      data: { organizationId, name: "Wholesale", nameKey: "wholesale" },
    }),
  );
  const better = await seedCompany(organizationId, "Northwind", {
    groupId,
    ownerId,
  });
  await seedEntry(organizationId, { companyId: better, authorId: ownerId });
  await seedCompany(organizationId, "Northwind Old", {
    groupId,
    duplicateOfId: better,
    archivedAt: SAVED_AT,
    archivedById: ownerId,
  });
  return better;
}

function groupsOf(organizationId: string): Promise<number> {
  return withoutTenantScope("test assertion", () =>
    prisma.companyGroup.count({ where: { organizationId } }),
  );
}

beforeEach(async () => {
  world = await createWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the tables of contacts", () => {
  it("lose everything of a deleted organization and nothing of another one", async () => {
    await fill(world.orgA, world.olga.id);
    await fill(world.orgB, world.celina.id);

    await prisma.organization.delete({ where: { id: world.orgA } });

    expect(await storedNames(world.orgA)).toEqual([]);
    expect(await groupsOf(world.orgA)).toBe(0);
    expect(await storedEntries(world.orgA)).toEqual([]);
    expect(await storedNames(world.orgB)).toEqual([
      "Northwind",
      "Northwind Old",
    ]);
    expect(await groupsOf(world.orgB)).toBe(1);
    expect(await storedEntries(world.orgB)).toHaveLength(1);
  });

  it("keep a company whose owner is deleted, without the owner", async () => {
    const company = await fill(world.orgA, world.marek.id);

    await prisma.user.delete({ where: { id: world.marek.id } });

    expect(await storedCompany(company)).toMatchObject({
      name: "Northwind",
      ownerId: null,
    });
  });

  it("keep an entry whose author is deleted, with the name and without the author", async () => {
    await fill(world.orgA, world.marek.id);

    await prisma.user.delete({ where: { id: world.marek.id } });

    expect(await storedEntries(world.orgA)).toMatchObject([
      { text: "Asked for a quote", authorId: null, authorName: "marek" },
    ]);
  });
});
