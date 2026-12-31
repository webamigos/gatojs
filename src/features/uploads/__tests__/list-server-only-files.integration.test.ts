import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock(
  "@/shared/lib/auth",
  async () =>
    (await import("@/shared/lib/mcp-tools/__tests__/tool-caller-fixture"))
      .authOfTheSession,
);

import {
  callAs,
  callInBrowser,
  pageWindowOf,
  readsOf,
  signIn,
  signOut,
  statementsOf,
  type Caller,
} from "@/shared/lib/mcp-tools/__tests__/tool-caller-fixture";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const TOOL = "uploads.list";

let owner: Caller;
let author: Caller;

async function storeFile(
  day: number,
  visibility: "PUBLIC" | "ORGANIZATION" | "SERVER",
  uploadedById: string | null = author.userId,
): Promise<void> {
  const fileName = `${visibility.toLowerCase()}-${day}`;
  await prisma.upload.create({
    data: {
      organizationId: author.organizationId,
      uploadedById,
      purpose: "report-file",
      key: `orgs/${author.organizationId}/report-file/${fileName}`,
      fileName,
      mimeType: "application/pdf",
      size: 19,
      visibility,
      createdAt: new Date(Date.UTC(2026, 11, day)),
    },
  });
}

async function pageFor(caller: Caller, input = {}) {
  const { items, hasMore } = await callAs(caller, TOOL, input);
  return { names: items.map(({ name }) => name), hasMore };
}

beforeEach(async () => {
  await resetDatabase();
  signOut();
  const anna = await createUser({ email: "anna@a.example" });
  const basia = await createUser({ email: "basia@a.example" });
  const { id } = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: anna.id, role: "owner" },
      { userId: basia.id, role: "member" },
    ],
  });
  owner = { userId: anna.id, organizationId: id };
  author = { userId: basia.id, organizationId: id };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the list of files next to files of the server", () => {
  beforeEach(async () => {
    await storeFile(9, "SERVER");
    await storeFile(8, "ORGANIZATION");
    await storeFile(7, "SERVER");
    await storeFile(6, "SERVER");
    await storeFile(5, "PUBLIC");
    await storeFile(4, "ORGANIZATION");
    await storeFile(3, "SERVER");
  });

  const shown = ["organization-8", "public-5", "organization-4"];

  it("does not show them to their author", async () => {
    expect(await pageFor(author)).toEqual({ names: shown, hasMore: false });
  });

  it("does not show them to a person who sees every file, whoever saved them", async () => {
    await storeFile(2, "SERVER", null);
    await storeFile(1, "SERVER", owner.userId);

    expect(await pageFor(owner)).toEqual({ names: shown, hasMore: false });
  });

  it.each([
    ["the author", () => author],
    ["the owner", () => owner],
  ])(
    "does not show them in the browser session of %s",
    async (_name, person) => {
      signIn(person());

      const { items, hasMore } = await callInBrowser(TOOL);

      expect(items.map(({ name }) => name)).toEqual(shown);
      expect(hasMore).toBe(false);
    },
  );

  describe.each([
    ["the author", () => author],
    ["the owner", () => owner],
  ])("on a page for %s", (_name, person) => {
    it.each([
      [{ limit: 1 }, ["organization-8"], true],
      [{ limit: 2 }, ["organization-8", "public-5"], true],
      [{ limit: 3 }, ["organization-8", "public-5", "organization-4"], false],
      [{ limit: 1, offset: 1 }, ["public-5"], true],
      [{ limit: 2, offset: 2 }, ["organization-4"], false],
      [{ limit: 2, offset: 3 }, [], false],
    ])(
      "%j takes only files that it shows: %j, hasMore %s",
      async (input, names, hasMore) => {
        expect(await pageFor(person(), input)).toEqual({ names, hasMore });
      },
    );
  });

  it("leaves them out in the one query that takes the page", async () => {
    const pages: unknown[] = [];

    const statements = await statementsOf(async () => {
      pages.push(await pageFor(owner, { limit: 2, offset: 1 }));
    });

    expect(pages).toEqual([
      { names: ["public-5", "organization-4"], hasMore: false },
    ]);
    expect(readsOf("uploads", statements).map(pageWindowOf)).toEqual([
      { limit: 3, offset: 1 },
    ]);
  });
});

describe("the list of an organization that has only files of the server", () => {
  it("is empty and has no more pages", async () => {
    await storeFile(2, "SERVER");
    await storeFile(1, "SERVER");

    expect(await callAs(owner, TOOL, { limit: 1 })).toEqual({
      items: [],
      hasMore: false,
    });
    expect(await callAs(author, TOOL, { limit: 1 })).toEqual({
      items: [],
      hasMore: false,
    });
  });
});
