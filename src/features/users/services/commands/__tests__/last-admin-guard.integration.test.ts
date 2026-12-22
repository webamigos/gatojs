import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { soleOwnerOrganizationCount } from "../last-admin-guard";

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

let world: {
  alice: { id: string };
  bob: { id: string };
  orgA: { id: string };
  orgB: { id: string };
};

beforeEach(async () => {
  await resetDatabase();
  const alice = await createUser({ email: "alice@a.example" });
  const bob = await createUser({ email: "bob@b.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: alice.id, role: "owner" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [
      { userId: alice.id, role: "owner" },
      { userId: bob.id, role: "owner" },
    ],
  });
  world = { alice, bob, orgA, orgB };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("soleOwnerOrganizationCount on uuid columns", () => {
  it("counts 1 for the owner of two organizations who is the sole owner of one", async () => {
    expect(world.orgA.id).toMatch(UUID_V4);
    expect(world.orgB.id).toMatch(UUID_V4);

    const count = await prisma.$transaction((tx) =>
      soleOwnerOrganizationCount(tx, world.alice.id),
    );

    expect(count).toBe(1);
  });

  it("counts 0 for a co-owner whose only organization has another owner", async () => {
    const count = await prisma.$transaction((tx) =>
      soleOwnerOrganizationCount(tx, world.bob.id),
    );

    expect(count).toBe(0);
  });

  it("counts 0 for a plain member of an organization that has no owner", async () => {
    const dave = await createUser({ email: "dave@d.example" });
    await createOrganization({
      name: "Org D",
      createdAt: new Date("2026-03-01T00:00:00.000Z"),
      members: [{ userId: dave.id, role: "member" }],
    });

    const count = await prisma.$transaction((tx) =>
      soleOwnerOrganizationCount(tx, dave.id),
    );

    expect(count).toBe(0);
  });

  it("counts 0 for a user who owns nothing", async () => {
    const carol = await createUser({ email: "carol@a.example" });

    const count = await prisma.$transaction((tx) =>
      soleOwnerOrganizationCount(tx, carol.id),
    );

    expect(count).toBe(0);
  });
});
