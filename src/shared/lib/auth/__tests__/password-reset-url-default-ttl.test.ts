import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, authContext } = vi.hoisted(() => ({
  mockPrisma: { verification: { create: vi.fn() } },
  authContext: {
    baseURL: "http://localhost:3000/api/auth",
    options: {} as {
      emailAndPassword?: { resetPasswordTokenExpiresIn?: number };
    },
  },
}));

vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { $context: Promise.resolve(authContext) },
}));

import { createPasswordResetUrl } from "../password-reset-url";

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2026-12-04T10:00:00.000Z"),
  });
  mockPrisma.verification.create.mockResolvedValue({ id: "ver-1" });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createPasswordResetUrl default expiry", () => {
  it.each([
    ["no emailAndPassword config", {}],
    ["an emailAndPassword config without the expiry", { emailAndPassword: {} }],
  ])("expires in one hour with %s", async (_label, options) => {
    authContext.options = options;

    await createPasswordResetUrl("u1");

    expect(mockPrisma.verification.create).toHaveBeenCalledTimes(1);
    expect(
      mockPrisma.verification.create.mock.calls[0]?.[0].data.expiresAt,
    ).toEqual(new Date("2026-12-04T11:00:00.000Z"));
  });

  it("uses the configured expiry when present", async () => {
    authContext.options = {
      emailAndPassword: { resetPasswordTokenExpiresIn: 120 },
    };

    await createPasswordResetUrl("u1");

    expect(
      mockPrisma.verification.create.mock.calls[0]?.[0].data.expiresAt,
    ).toEqual(new Date("2026-12-04T10:02:00.000Z"));
  });
});
