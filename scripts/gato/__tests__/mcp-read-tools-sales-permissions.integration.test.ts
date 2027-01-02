import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: {
      jobs: { enabled: false },
      webhooks: { enabled: false },
      contacts: { permissions: { "contacts.view": ["owner", "admin"] } },
      catalog: { permissions: { "catalog.view": ["owner", "admin"] } },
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
} from "@/features/mcp/__tests__/mcp-client-fixture";
import { prisma } from "@/shared/lib/prisma";
import {
  seedReadToolsWorld,
  type ReadToolsWorld,
} from "./mcp-read-tools-fixture";

let world: ReadToolsWorld;

beforeEach(async () => {
  world = await seedReadToolsWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a member without the right to see contacts and the catalog", () => {
  it("has none of their tools on the list", async () => {
    expect(await listedNames(world.basiaInAlfa)).toEqual([
      "mcp_whoami",
      "uploads_list",
    ]);
  });

  it.each([
    "catalog_get-price",
    "catalog_search-products",
    "contacts_get-company",
    "contacts_get-person",
    "contacts_list-follow-ups",
    "contacts_search-companies",
  ])("is answered as if %s did not exist", async (name) => {
    expect(await callTool(world.basiaInAlfa, name)).toEqual({
      jsonrpc: "2.0",
      id: 7,
      error: { code: -32602, message: `Tool ${name} not found` },
    });
  });
});
