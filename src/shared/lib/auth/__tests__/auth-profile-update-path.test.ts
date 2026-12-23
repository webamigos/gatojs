import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, mockEnv } = vi.hoisted(() => ({
  mockPrisma: {
    user: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    session: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  },
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
    AUTH_PUBLIC_SIGNUP: false,
    MULTI_ORG: true,
    ADMIN_IMPERSONATION: false,
  },
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: mockPrisma,
  authPrisma: mockPrisma,
}));

import { auth } from "../index";

const ORIGIN = "http://localhost:3000";

beforeEach(() => {
  vi.resetAllMocks();
});

describe("/update-user on the configured auth", () => {
  it.each([
    [{ name: "Anna" }],
    [{ name: "Anna", userId: "not-a-uuid" }],
    [{ email: "x@example.com" }],
    [{}],
  ])(
    "an HTTP request without a session and with the body %j is refused with ACCOUNT_PAGE_ONLY before any other rule",
    async (body) => {
      const response = await auth.handler(
        new Request(`${ORIGIN}/api/auth/update-user`, {
          method: "POST",
          headers: { origin: ORIGIN, "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      );

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        code: "ACCOUNT_PAGE_ONLY",
        message: "This change is only available on the account page",
      });
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    },
  );

  it("a server call without a session gets the endpoint's own 401", async () => {
    await expect(
      auth.api.updateUser({ body: { name: "Anna" }, headers: new Headers() }),
    ).rejects.toMatchObject({ statusCode: 401 });
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });
});
