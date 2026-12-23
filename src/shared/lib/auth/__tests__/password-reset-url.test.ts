import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, mockEnv } = vi.hoisted(() => ({
  mockPrisma: {
    verification: {
      create: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
    AUTH_PUBLIC_SIGNUP: false,
    MULTI_ORG: false,
  },
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: mockPrisma,
  authPrisma: mockPrisma,
}));

import { createPasswordResetUrl } from "../password-reset-url";

type VerificationData = {
  identifier: string;
  value: string;
  expiresAt: Date;
};

const created: VerificationData[] = [];

beforeEach(() => {
  created.length = 0;
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2026-12-04T10:00:00.000Z"),
  });
  mockPrisma.verification.create.mockImplementation(
    async ({ data }: { data: VerificationData }) => {
      created.push(data);
      return { ...data, id: `ver-${created.length}` };
    },
  );
  mockPrisma.verification.findMany.mockResolvedValue([]);
  mockPrisma.verification.findFirst.mockResolvedValue(null);
  mockPrisma.verification.deleteMany.mockResolvedValue({ count: 0 });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createPasswordResetUrl", () => {
  it("returns the better-auth reset route with a 24 character token and the reset-password callback", async () => {
    const url = await createPasswordResetUrl("u1");

    expect(
      url.startsWith("http://localhost:3000/api/auth/reset-password/"),
    ).toBe(true);
    expect(url.endsWith("?callbackURL=%2Freset-password")).toBe(true);
    const token = url
      .slice("http://localhost:3000/api/auth/reset-password/".length)
      .split("?")[0];
    expect(token).toHaveLength(24);
  });

  it("stores exactly one verification row for the user that expires in 48 hours", async () => {
    const url = await createPasswordResetUrl("u1");

    const token = url
      .slice("http://localhost:3000/api/auth/reset-password/".length)
      .split("?")[0];
    expect(created).toEqual([
      {
        identifier: `reset-password:${token}`,
        value: "u1",
        expiresAt: new Date("2026-12-06T10:00:00.000Z"),
      },
    ]);
  });

  it("gives two different tokens for two calls and stores each", async () => {
    const first = await createPasswordResetUrl("u1");
    const second = await createPasswordResetUrl("u1");

    expect(first).not.toBe(second);
    expect(created).toHaveLength(2);
    expect(created[0]?.identifier).not.toBe(created[1]?.identifier);
  });

  it("stores the id of the requested user", async () => {
    await createPasswordResetUrl("other-user");

    expect(created.map((row) => row.value)).toEqual(["other-user"]);
  });
});
