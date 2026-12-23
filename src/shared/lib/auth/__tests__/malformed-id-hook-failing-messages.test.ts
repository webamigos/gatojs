import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureLogs, type LogCapture } from "@/test/logs";

const { mockPrisma, mockEnv, loadFailure } = vi.hoisted(() => ({
  loadFailure: new Error("messages unavailable 7f3c"),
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
  loadMessages: vi.fn(async () => {
    throw loadFailure;
  }),
}));

import { auth } from "../index";

const ORIGIN = "http://localhost:3000";

let logs: LogCapture;

beforeEach(() => {
  vi.clearAllMocks();
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

describe("the malformed id guard when loading the messages fails", () => {
  it.each([
    ["the default locale", {}],
    ["en", { cookie: "NEXT_LOCALE=en" }],
  ])(
    "a malformed userId still gets 400 with the English fallback text for %s",
    async (_label, headers) => {
      const response = await auth.handler(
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

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        code: "core.invalid-input",
        message: "Invalid data",
      });
    },
  );
});

describe("logging a failed message load", () => {
  it("logs one error with the exact message and the thrown error", async () => {
    await auth.handler(
      new Request(`${ORIGIN}/api/auth/admin/ban-user`, {
        method: "POST",
        headers: { origin: ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ userId: "user-1" }),
      }),
    );

    const errors = logs.records.filter((record) => record.level === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      message: "[AUTH] invalid-input message failed to load",
      attributes: {
        "err.type": "Error",
        "err.message": "messages unavailable 7f3c",
      },
    });
  });
});
