import { describe, expect, it, vi } from "vitest";

const { mockPrisma, mockEnv, mockTrackServiceModeEntry } = vi.hoisted(() => ({
  mockPrisma: {
    session: { create: vi.fn() },
    member: { findFirst: vi.fn() },
    user: { findUnique: vi.fn(), findFirst: vi.fn() },
    organization: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
    AUTH_PUBLIC_SIGNUP: false,
    MULTI_ORG: false,
    ADMIN_IMPERSONATION: false,
  },
  mockTrackServiceModeEntry: vi.fn(),
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: mockPrisma,
  authPrisma: mockPrisma,
}));
vi.mock("@/shared/lib/mailer", () => ({
  sendOrganizationInvitationEmail: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
}));
vi.mock("@/features/organizations/services/service-mode-entry", () => ({
  trackServiceModeEntry: mockTrackServiceModeEntry,
}));

import { auth } from "../index";

async function runAfter(path: string, returned: unknown) {
  const after = auth.options.hooks?.after;
  if (after === undefined) {
    throw new Error("after hook missing");
  }
  return after({ path, context: { returned } } as never);
}

describe("auth after hook: the impersonation reason is stripped from responses", () => {
  it("removes session.impersonationReason from the impersonate-user response and keeps the rest", async () => {
    const result = await runAfter("/admin/impersonate-user", {
      session: {
        id: "s-1",
        impersonatedBy: "u-super",
        impersonationReason: "TICKET-42",
      },
      user: { id: "u-target", email: "target@example.com" },
    });

    expect(result).toEqual({
      session: { id: "s-1", impersonatedBy: "u-super" },
      user: { id: "u-target", email: "target@example.com" },
    });
  });

  it.each([
    "/get-session",
    "/sign-in/email",
    "/admin/impersonate-user",
    "/organization/set-active",
    "/any/future/endpoint",
  ])(
    "removes session.impersonationReason from the %s response",
    async (path) => {
      const result = await runAfter(path, {
        session: { id: "s-1", impersonationReason: "TICKET-42" },
        user: { id: "u-1" },
      });

      expect(result).toEqual({ session: { id: "s-1" }, user: { id: "u-1" } });
    },
  );

  it.each([
    ["null", null],
    ["a string", "plain text"],
    ["a number", 7],
    ["undefined", undefined],
    ["an empty object", {}],
    ["an object without a session", { user: { id: "u-1" } }],
    ["a null session", { session: null }],
  ])(
    "a response that is %s passes through untouched and does not throw",
    async (_label, returned) => {
      for (const path of ["/admin/impersonate-user", "/get-session"]) {
        await expect(runAfter(path, returned)).resolves.toBeUndefined();
      }
    },
  );
});
