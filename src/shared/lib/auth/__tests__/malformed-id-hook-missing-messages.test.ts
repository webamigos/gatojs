import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, mockEnv } = vi.hoisted(() => ({
  mockPrisma: {
    user: { findFirst: vi.fn(), findUnique: vi.fn() },
    session: { findFirst: vi.fn(), findUnique: vi.fn() },
    member: { findFirst: vi.fn() },
    invitation: { findFirst: vi.fn() },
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
vi.mock("@/i18n/load-messages", () => ({
  loadMessages: vi.fn(async () => ({})),
}));

import { auth } from "../index";

const ORIGIN = "http://localhost:3000";

function postBanUser(headers: Record<string, string>): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth/admin/ban-user`, {
      method: "POST",
      headers: {
        origin: ORIGIN,
        "content-type": "application/json",
        ...headers,
      },
      body: JSON.stringify({ userId: "user-1" }),
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("the malformed id guard when the locale messages have no text", () => {
  it.each([
    ["the default locale", {}],
    ["en", { cookie: "NEXT_LOCALE=en" }],
  ])(
    "answers 400 with the English fallback text for %s",
    async (_label, headers) => {
      const response = await postBanUser(headers);

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        code: "core.invalid-input",
        message: "Invalid data",
      });
    },
  );
});
