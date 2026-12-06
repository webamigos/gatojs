import { hashPassword } from "better-auth/crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/mailer", () => ({
  sendOrganizationInvitationEmail: vi.fn(async () => undefined),
  sendPasswordResetEmail: vi.fn(async () => undefined),
}));

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const PASSWORD = "Haslo-testowe-123!";
const EMAIL = "u1@a.example";

let userId: string;

async function rejection(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error as { status: string; body?: { code?: string } };
  }
  throw new Error("expected rejection");
}

beforeEach(async () => {
  await resetDatabase();
  const user = await createUser({ email: EMAIL });
  userId = user.id;
  await prisma.account.create({
    data: {
      userId,
      accountId: userId,
      providerId: "credential",
      password: await hashPassword(PASSWORD),
    },
  });
  await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId, role: "owner" }],
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("sign-in of a suspended user", () => {
  it("rejects the right password with FORBIDDEN and BANNED_USER and creates no session", async () => {
    await prisma.user.update({
      where: { id: userId },
      data: { banned: true, banReason: "spam", banExpires: null },
    });

    const error = await rejection(
      auth.api.signInEmail({ body: { email: EMAIL, password: PASSWORD } }),
    );

    expect(error.status).toBe("FORBIDDEN");
    expect(error.body?.code).toBe("BANNED_USER");
    expect(await prisma.session.count({ where: { userId } })).toBe(0);
  });

  it("rejects a wrong password with INVALID_EMAIL_OR_PASSWORD without revealing the ban", async () => {
    await prisma.user.update({
      where: { id: userId },
      data: { banned: true, banReason: "spam", banExpires: null },
    });

    const error = await rejection(
      auth.api.signInEmail({
        body: { email: EMAIL, password: "zle-haslo-123" },
      }),
    );

    expect(error.body?.code).toBe("INVALID_EMAIL_OR_PASSWORD");
  });

  it("signs in after the ban expired and clears the ban fields", async () => {
    await prisma.user.update({
      where: { id: userId },
      data: {
        banned: true,
        banReason: "spam",
        banExpires: new Date(Date.now() - 1000),
      },
    });

    const result = await auth.api.signInEmail({
      body: { email: EMAIL, password: PASSWORD },
    });

    expect(result.user.id).toBe(userId);
    const row = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { banned: true, banReason: true, banExpires: true },
    });
    expect(row).toEqual({ banned: false, banReason: null, banExpires: null });
  });

  it("rejects a ban that has not expired yet", async () => {
    await prisma.user.update({
      where: { id: userId },
      data: {
        banned: true,
        banReason: "spam",
        banExpires: new Date(Date.now() + 3_600_000),
      },
    });

    const error = await rejection(
      auth.api.signInEmail({ body: { email: EMAIL, password: PASSWORD } }),
    );

    expect(error.body?.code).toBe("BANNED_USER");
  });
});
