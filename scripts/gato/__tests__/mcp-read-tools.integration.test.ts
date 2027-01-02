import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    app: { name: "Gato app" },
    security: { requestTenantGuard: "error" },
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
  listedTools,
  toolAnswer,
} from "@/features/mcp/__tests__/mcp-client-fixture";
import { prisma } from "@/shared/lib/prisma";
import {
  readsOf,
  statementsOf,
} from "@/shared/lib/mcp-tools/__tests__/tool-caller-fixture";
import {
  seedReadToolsWorld,
  storeFiles,
  type ReadToolsWorld,
} from "./mcp-read-tools-fixture";

interface Page {
  items: Record<string, unknown>[];
  hasMore: boolean;
  truncated?: boolean;
}

const LISTS = new Set([
  "audit-logs_list",
  "catalog_search-products",
  "contacts_list-follow-ups",
  "contacts_search-companies",
  "organizations_list-members",
  "uploads_list",
]);

let world: ReadToolsWorld;

async function pageOf(
  token: string,
  name: string,
  input: Record<string, unknown> = {},
): Promise<Page> {
  const answer = await toolAnswer(token, name, input);
  expect(answer.isError).not.toBe(true);
  expect(JSON.parse(answer.content[0]?.text ?? "")).toEqual(
    answer.structuredContent,
  );
  return answer.structuredContent as unknown as Page;
}

async function storeEntry(
  organizationId: string,
  entityId: string,
): Promise<void> {
  await prisma.auditLog.create({
    data: {
      organizationId,
      userId: world.annaId,
      action: "member.role_changed",
      entityType: "member",
      entityId,
      oldData: { role: "secret-before" },
      newData: { role: "secret-after" },
    },
  });
}

async function setRole(
  organizationId: string,
  userId: string,
  role: string,
): Promise<void> {
  await prisma.member.updateMany({
    where: { organizationId, userId },
    data: { role },
  });
}

beforeEach(async () => {
  world = await seedReadToolsWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the read tools that an AI app sees", () => {
  it("are all for an owner, and no members or audit log for a member", async () => {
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
      "uploads_list",
    ]);
    expect(await listedNames(world.annaInBeta)).toEqual([
      "catalog_get-price",
      "catalog_search-products",
      "contacts_get-company",
      "contacts_get-person",
      "contacts_list-follow-ups",
      "contacts_search-companies",
      "mcp_whoami",
      "uploads_list",
    ]);
    expect(await listedNames(world.basiaInAlfa)).toEqual([
      "catalog_get-price",
      "catalog_search-products",
      "contacts_get-company",
      "contacts_get-person",
      "contacts_list-follow-ups",
      "contacts_search-companies",
      "mcp_whoami",
      "uploads_list",
    ]);
  });

  it.each(["organizations_list-members", "audit-logs_list"])(
    "answer a member who calls %s as if it did not exist",
    async (name) => {
      expect(await callTool(world.basiaInAlfa, name)).toEqual({
        jsonrpc: "2.0",
        id: 7,
        error: { code: -32602, message: `Tool ${name} not found` },
      });
    },
  );

  it("say how long a page of a list may be", async () => {
    const tools = await listedTools(world.annaInAlfa);
    const inputs = tools
      .filter(({ name }) => LISTS.has(name))
      .map(({ inputSchema }) => inputSchema.properties);

    expect(inputs).toHaveLength(6);
    for (const input of inputs) {
      expect(input).toMatchObject({
        limit: { type: "integer", minimum: 1, maximum: 100, default: 50 },
        offset: { type: "integer", minimum: 0, maximum: 10_000, default: 0 },
      });
    }
  });
});

describe("an answer of a read tool", () => {
  it("has only the rows of the organization of the token", async () => {
    await setRole(world.betaId, world.annaId, "admin");
    await storeFiles(world.alfaId, ["file-of-alfa"]);
    await storeFiles(world.betaId, ["file-of-beta"]);
    await storeEntry(world.alfaId, "entry-of-alfa");
    await storeEntry(world.betaId, "entry-of-beta");

    expect(await pageOf(world.annaInAlfa, "uploads_list")).toMatchObject({
      items: [{ name: "file-of-alfa" }],
      hasMore: false,
    });
    expect(await pageOf(world.annaInBeta, "uploads_list")).toMatchObject({
      items: [{ name: "file-of-beta" }],
      hasMore: false,
    });
    expect(await pageOf(world.annaInAlfa, "audit-logs_list")).toMatchObject({
      items: [{ entityId: "entry-of-alfa", actor: "anna" }],
      hasMore: false,
    });
    expect(await pageOf(world.annaInBeta, "audit-logs_list")).toMatchObject({
      items: [{ entityId: "entry-of-beta", actor: "anna" }],
      hasMore: false,
    });
    expect(
      await pageOf(world.annaInAlfa, "organizations_list-members"),
    ).toMatchObject({ items: [{ name: "anna" }, { name: "basia" }] });
    expect(
      await pageOf(world.annaInBeta, "organizations_list-members"),
    ).toMatchObject({ items: [{ name: "anna" }, { name: "gosia" }] });
  });

  it("has no address, storage key or changed data, not even as a key", async () => {
    await storeFiles(world.alfaId, ["logo.png"]);
    await storeEntry(world.alfaId, "member-1");

    const answers = JSON.stringify([
      await callTool(world.annaInAlfa, "uploads_list"),
      await callTool(world.annaInAlfa, "audit-logs_list"),
      await callTool(world.annaInAlfa, "organizations_list-members"),
    ]);

    expect(answers).toContain("logo.png");
    expect(answers).toContain("member-1");
    expect(answers).toContain("basia");
    expect(answers).not.toContain("@example.com");
    expect(answers).not.toContain("secret-");
    expect(answers).not.toContain("/api/uploads");
    expect(answers).not.toMatch(/email|oldData|newData/);
  });
});

describe("the input of the audit log tool", () => {
  it.each([
    [{ from: "2026-02-30" }, /^Invalid input: from: /],
    [{ to: "2026-02-30" }, /^Invalid input: to: /],
    [
      { from: "2026-12-02", to: "2026-12-01" },
      /^Invalid input: from must not be later than to$/,
    ],
    [{ limit: 101 }, /^Invalid input: limit: /],
    [{ offset: 10_001 }, /^Invalid input: offset: /],
  ])("%j is refused before an entry is read", async (input, text) => {
    await storeEntry(world.alfaId, "member-1");
    let answer: Awaited<ReturnType<typeof toolAnswer>> | undefined;

    const statements = await statementsOf(async () => {
      answer = await toolAnswer(world.annaInAlfa, "audit-logs_list", input);
    });

    expect(answer?.isError).toBe(true);
    expect(answer?.content[0]?.text).toMatch(text);
    expect(answer).not.toHaveProperty("structuredContent");
    expect(statements.length).toBeGreaterThan(0);
    expect(readsOf("audit_logs", statements)).toEqual([]);
  });
});

describe("a page that is too large to send whole", () => {
  const LONG_NAMES = Array.from(
    { length: 60 },
    (_, index) => `${String(index + 1).padStart(2, "0")}-${"x".repeat(1200)}`,
  );

  function startsOf({ items }: Page): string[] {
    return items.map(({ name }) => String(name).slice(0, 2));
  }

  beforeEach(() => storeFiles(world.alfaId, LONG_NAMES));

  it("says that it was cut and that there is more, although the database had no more", async () => {
    const page = await pageOf(world.annaInAlfa, "uploads_list", { limit: 100 });

    expect(page.items).toHaveLength(30);
    expect(startsOf(page)[0]).toBe("60");
    expect(startsOf(page)[29]).toBe("31");
    expect(page.hasMore).toBe(true);
    expect(page.truncated).toBe(true);
  });

  it("is continued without a loss from the number of items that came back", async () => {
    const first = await pageOf(world.annaInAlfa, "uploads_list", {
      limit: 100,
    });
    const second = await pageOf(world.annaInAlfa, "uploads_list", {
      limit: 100,
      offset: first.items.length,
    });

    expect(second.items).toHaveLength(30);
    expect(startsOf(second)[0]).toBe("30");
    expect(startsOf(second)[29]).toBe("01");
    expect(second.hasMore).toBe(false);
    expect(second).not.toHaveProperty("truncated");
    expect(new Set([...startsOf(first), ...startsOf(second)]).size).toBe(60);
  });
});
