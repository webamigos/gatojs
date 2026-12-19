import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.AUTH_PUBLIC_SIGNUP = "true";
});

vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));
import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

beforeEach(async () => {
  await resetDatabase();
  const owner = await createUser({ email: "owner@a.example", role: "admin" });
  await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
});

function signUp(email: string, password: string): Promise<Response> {
  return auth.handler(
    new Request("http://localhost:3000/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
      },
      body: JSON.stringify({ name: "Ann", email, password }),
    }),
  );
}

describe("default password minimum length on POST /api/auth/sign-up/email", () => {
  it("refuses 7 characters with 400 PASSWORD_TOO_SHORT", async () => {
    const response = await signUp("ann@example.com", "seven77");

    expect(response.status).toBe(400);
    expect(((await response.json()) as { code?: string }).code).toBe(
      "PASSWORD_TOO_SHORT",
    );
    expect(
      await prisma.user.count({ where: { email: "ann@example.com" } }),
    ).toBe(0);
  });

  it("accepts 8 characters with 200", async () => {
    const response = await signUp("ann@example.com", "eight888");

    expect(response.status).toBe(200);
    expect(
      await prisma.user.count({ where: { email: "ann@example.com" } }),
    ).toBe(1);
  });

  it("refuses 129 characters with 400 PASSWORD_TOO_LONG", async () => {
    const response = await signUp("ann@example.com", "a".repeat(129));

    expect(response.status).toBe(400);
    expect(((await response.json()) as { code?: string }).code).toBe(
      "PASSWORD_TOO_LONG",
    );
  });
});

describe("default session lifetime", () => {
  it("stores a session that expires 7 days after it was created", async () => {
    const response = await signUp("ann@example.com", "eight888");
    expect(response.status).toBe(200);

    const signedIn = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          email: "ann@example.com",
          password: "eight888",
        }),
      }),
    );
    expect(signedIn.status).toBe(200);
    const ann = await prisma.user.findUniqueOrThrow({
      where: { email: "ann@example.com" },
      select: { id: true },
    });
    const session = await prisma.session.findFirstOrThrow({
      where: { userId: ann.id },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true, expiresAt: true },
    });

    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    expect(
      Math.abs(
        session.expiresAt.getTime() - session.createdAt.getTime() - sevenDaysMs,
      ),
    ).toBeLessThan(5000);
  });
});
