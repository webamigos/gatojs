import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";
import { CORRECT_HORSE_HASH } from "./admin-import-users.fixture";

const ID = "958d883a-554d-531e-b6ec-d4f15fbbf01c";
const EMAIL = "anna@example.com";

beforeEach(async () => {
  await resetDatabase();
  await auth.api.createUser({
    body: {
      email: EMAIL,
      name: "Anna Nowak",
      role: "user",
      data: {
        id: ID,
        emailVerified: true,
        createdAt: new Date("2024-03-01T08:00:00.000Z"),
      },
    },
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function addCredentialAccount(): Promise<void> {
  await prisma.account.create({
    data: {
      userId: ID,
      accountId: ID,
      providerId: "credential",
      password: CORRECT_HORSE_HASH,
    },
  });
}

describe("better-auth, which the import of people relies on", () => {
  it("keeps the version 5 id and the creation date of a person created without a password", async () => {
    expect(
      await prisma.user.findMany({
        select: {
          id: true,
          email: true,
          role: true,
          emailVerified: true,
          createdAt: true,
        },
      }),
    ).toEqual([
      {
        id: "958d883a-554d-531e-b6ec-d4f15fbbf01c",
        email: "anna@example.com",
        role: "user",
        emailVerified: true,
        createdAt: new Date("2024-03-01T08:00:00.000Z"),
      },
    ]);
    expect(await prisma.account.count()).toBe(0);
  });

  it("signs a person in with the password of a copied hash", async () => {
    await addCredentialAccount();

    const { user } = await auth.api.signInEmail({
      body: { email: EMAIL, password: "Correct-Horse-1" },
    });

    expect(user.id).toBe("958d883a-554d-531e-b6ec-d4f15fbbf01c");
    expect(await prisma.session.count({ where: { userId: ID } })).toBe(1);
  });

  it("refuses another password for a copied hash", async () => {
    await addCredentialAccount();

    await expect(
      auth.api.signInEmail({
        body: { email: EMAIL, password: "Correct-Horse-2" },
      }),
    ).rejects.toMatchObject({ status: "UNAUTHORIZED" });
    expect(await prisma.session.count()).toBe(0);
  });

  it("refuses every password of a person without a credential account", async () => {
    await expect(
      auth.api.signInEmail({
        body: { email: EMAIL, password: "Correct-Horse-1" },
      }),
    ).rejects.toMatchObject({ status: "UNAUTHORIZED" });
    expect(await prisma.session.count()).toBe(0);
  });
});
