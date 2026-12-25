import { beforeEach, describe, expect, it, vi } from "vitest";

const { database, session } = vi.hoisted(() => ({
  database: { reads: 0 },
  session: { impersonatedBy: null as string | null },
}));

vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("next-intl/server", async () => {
  const { nextIntlServer } = await import("./server-request-fixture");
  return nextIntlServer;
});
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/prisma", () => {
  const prisma: unknown = new Proxy(
    {},
    {
      get: () => {
        database.reads += 1;
        throw new Error("the database was reached");
      },
    },
  );
  return { prisma, authPrisma: prisma };
});
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getOrgContext: async () => ({
    userId: "0190a000-0000-7000-8000-0000000000a1",
    organizationId: "0190a000-0000-7000-8000-0000000000b1",
    orgRole: "owner",
    memberRole: "owner",
    userRole: "user",
    serviceMode: false,
    impersonatedBy: session.impersonatedBy,
    timezone: "UTC",
  }),
}));
vi.mock("@/shared/lib/auth/helpers", () => ({
  getAdminUserOrNull: async () => null,
}));

import { disconnectCommand } from "../services/commands/disconnect-command";

beforeEach(() => {
  database.reads = 0;
  session.impersonatedBy = null;
});

describe("disconnecting an app", () => {
  it("is refused while another user acts as the person, before the database", async () => {
    session.impersonatedBy = "0190a000-0000-7000-8000-0000000000a9";

    expect(await disconnectCommand({ clientId: "client-1" })).toMatchObject({
      success: false,
      code: "core.impersonation-blocked",
    });
    expect(database.reads).toBe(0);
  });

  it("fails without details when the database fails", async () => {
    expect(await disconnectCommand({ clientId: "client-1" })).toEqual({
      success: false,
      code: "mcp.disconnect-failed",
      error: "Could not disconnect the AI app. Try again.",
    });
  });
});
