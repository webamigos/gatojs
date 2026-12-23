import { verifyPassword } from "better-auth/crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/shared/lib/prisma";
import { createUser, resetDatabase } from "@/test/integration/database";
import { seedPerfData } from "../perf/seed";

const SEED_TIMEOUT_MS = 60_000;

function seed(adminPassword: string): Promise<void> {
  return seedPerfData({
    databaseUrl: process.env.DATABASE_URL ?? "",
    adminPassword,
  });
}

async function memberCounts(): Promise<number[]> {
  const organizations = await prisma.organization.findMany({
    select: { _count: { select: { members: true } } },
  });
  return organizations
    .map((organization) => organization._count.members)
    .sort((left, right) => right - left);
}

afterAll(async () => {
  await resetDatabase();
  await prisma.$disconnect();
});

describe("the measurement seed on a real database", () => {
  beforeAll(async () => {
    await resetDatabase();
    await seed("first-password-1234");
  }, SEED_TIMEOUT_MS);

  it("creates one organization of 5,000 and two of 10", async () => {
    expect(await memberCounts()).toEqual([5000, 10, 10]);
    expect(await prisma.user.count()).toBe(5020);
  });

  it("suspends 50 people, all in the large organization", async () => {
    const suspended = await prisma.member.groupBy({
      by: ["organizationId"],
      where: { user: { banned: true } },
      _count: true,
    });

    expect(await prisma.user.count({ where: { banned: true } })).toBe(50);
    expect(suspended).toHaveLength(1);
    expect(suspended[0]?._count).toBe(50);
  });

  it("creates one global admin, who owns the large organization and can sign in", async () => {
    const admins = await prisma.user.findMany({
      where: { role: { not: "user" } },
      select: {
        email: true,
        role: true,
        emailVerified: true,
        banned: true,
        members: {
          select: {
            role: true,
            organization: { select: { _count: { select: { members: true } } } },
          },
        },
      },
    });

    expect(admins).toEqual([
      {
        email: "admin@perf.example",
        role: "admin",
        emailVerified: true,
        banned: false,
        members: [
          { role: "owner", organization: { _count: { members: 5000 } } },
        ],
      },
    ]);
  });
});

describe("the measurement seed run again", () => {
  beforeAll(async () => {
    await resetDatabase();
    await createUser({ email: "grace@own.example" });
    await seed("first-password-1234");
    await seed("second-password-5678");
  }, SEED_TIMEOUT_MS);

  it("leaves 5,020 seeded users, not 10,040", async () => {
    expect(
      await prisma.user.count({
        where: { email: { not: "grace@own.example" } },
      }),
    ).toBe(5020);
    expect(await prisma.user.count({ where: { banned: true } })).toBe(50);
    expect(await memberCounts()).toEqual([5000, 10, 10]);
  });

  it("keeps people the seed did not create", async () => {
    expect(
      await prisma.user.count({ where: { email: "grace@own.example" } }),
    ).toBe(1);
  });

  it("lets the admin sign in with the password of the last run", async () => {
    const accounts = await prisma.account.findMany({
      where: { user: { email: "admin@perf.example" } },
      select: { providerId: true, password: true },
    });

    expect(accounts).toHaveLength(1);
    expect(accounts[0]?.providerId).toBe("credential");
    await expect(
      verifyPassword({
        hash: accounts[0]?.password ?? "",
        password: "second-password-5678",
      }),
    ).resolves.toBe(true);
  });
});
