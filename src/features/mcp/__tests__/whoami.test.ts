import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({ default: { app: { name: "Gato app" } } }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    user: {
      findUniqueOrThrow: async () => ({ id: "user-1", name: "Anna" }),
    },
    organization: {
      findUniqueOrThrow: async () => ({ id: "organization-1", name: "Alfa" }),
    },
  },
}));
vi.mock("@/shared/lib/auth/org-context", () => ({
  getOrgContext: async () => ({
    userId: "user-1",
    organizationId: "organization-1",
    orgRole: "member",
    memberRole: "accountant",
    timezone: "Europe/Warsaw",
  }),
}));

import { runWithRequestPrincipal } from "@/shared/lib/auth/request-principal";
import { whoami } from "../services/queries/whoami-query";

const ANNA = {
  user: { id: "user-1", name: "Anna" },
  organization: {
    id: "organization-1",
    name: "Alfa",
    timezone: "Europe/Warsaw",
  },
  role: "accountant",
  app: "Gato app",
};

describe("who the caller is", () => {
  it("has the scopes of the token in a call of an app", async () => {
    expect(
      await runWithRequestPrincipal(
        {
          channel: "mcp",
          userId: "user-1",
          organizationId: "organization-1",
          accountRole: "user",
          credentialId: "client-1",
          scopes: ["mcp:read", "offline_access"],
          correlationId: "0190a000-0000-7000-8000-000000000001",
        },
        whoami,
      ),
    ).toEqual({ ...ANNA, scopes: ["mcp:read", "offline_access"] });
  });

  it("has no scopes without a token", async () => {
    expect(await whoami()).toEqual({ ...ANNA, scopes: [] });
  });
});
