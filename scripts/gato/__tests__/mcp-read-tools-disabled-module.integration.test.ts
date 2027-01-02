import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: {
      jobs: { enabled: false },
      webhooks: { enabled: false },
      uploads: { enabled: false },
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
  storeFiles,
  type ReadToolsWorld,
} from "./mcp-read-tools-fixture";

let world: ReadToolsWorld;

beforeEach(async () => {
  world = await seedReadToolsWorld();
  await storeFiles(world.alfaId, ["logo.png"]);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a project that disabled the uploads module", () => {
  it("lists the tools of its other modules and no files", async () => {
    expect(await listedNames(world.annaInAlfa)).toEqual([
      "audit-logs_list",
      "catalog_get-price",
      "catalog_search-products",
      "contacts_get-company",
      "contacts_get-person",
      "contacts_list-follow-ups",
      "contacts_search-companies",
      "mcp_whoami",
      "organizations_list-members",
    ]);
  });

  it("answers a call of uploads_list as if it did not exist", async () => {
    expect(await callTool(world.annaInAlfa, "uploads_list")).toEqual({
      jsonrpc: "2.0",
      id: 7,
      error: { code: -32602, message: "Tool uploads_list not found" },
    });
  });
});
