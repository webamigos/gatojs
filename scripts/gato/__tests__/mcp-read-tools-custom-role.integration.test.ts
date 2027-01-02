import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    organizationRoles: {
      office: {
        base: "member",
        label: { en: "Office", pl: "Biuro" },
        permissions: ["organizations.view-members"],
      },
    },
    modules: {
      jobs: { enabled: false },
      webhooks: { enabled: false },
    },
  },
}));
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("a call was redirected");
  },
}));

import {
  callTool,
  listedNames,
  toolAnswer,
} from "@/features/mcp/__tests__/mcp-client-fixture";
import { prisma } from "@/shared/lib/prisma";
import {
  seedReadToolsWorld,
  type ReadToolsWorld,
} from "./mcp-read-tools-fixture";

let world: ReadToolsWorld;

beforeEach(async () => {
  world = await seedReadToolsWorld();
  await prisma.member.updateMany({
    where: { organizationId: world.alfaId, userId: world.basiaId },
    data: { role: "office" },
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a role of the project that grants organizations.view-members", () => {
  it("sees the list of members and not the audit log", async () => {
    expect(await listedNames(world.basiaInAlfa)).toEqual([
      "catalog_get-price",
      "catalog_search-products",
      "contacts_get-company",
      "contacts_get-person",
      "contacts_list-follow-ups",
      "contacts_search-companies",
      "mcp_whoami",
      "organizations_list-members",
      "uploads_list",
    ]);
    expect(
      (await callTool(world.basiaInAlfa, "audit-logs_list")).error,
    ).toEqual({ code: -32602, message: "Tool audit-logs_list not found" });
  });

  it("reads the members with their stored roles", async () => {
    const answer = await toolAnswer(
      world.basiaInAlfa,
      "organizations_list-members",
    );

    expect(answer.structuredContent).toEqual({
      items: [
        { id: world.annaId, name: "anna", role: "owner", suspended: false },
        { id: world.basiaId, name: "basia", role: "office", suspended: false },
      ],
      hasMore: false,
    });
  });
});
