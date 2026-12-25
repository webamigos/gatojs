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

import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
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

const TOOL = "uploads.list";
const FIRST = "0190a000-0000-7000-8000-000000000101";
const SECOND = "0190a000-0000-7000-8000-000000000102";
const THIRD = "0190a000-0000-7000-8000-000000000103";

let annaInA: Caller;
let annaInB: Caller;
let basiaInA: Caller;
let basiaInB: Caller;
let celinaInA: Caller;

interface StoredFile {
  id?: string;
  fileName: string;
  createdAt?: string;
  uploadedById?: string | null;
  visibility?: "PUBLIC" | "ORGANIZATION";
}

async function storeFiles(
  { organizationId, userId }: Caller,
  files: StoredFile[],
): Promise<void> {
  await prisma.upload.createMany({
    data: files.map(
      ({ createdAt, uploadedById, visibility, ...file }, index) => ({
        ...file,
        organizationId,
        uploadedById: uploadedById === undefined ? userId : uploadedById,
        purpose: "editor-image",
        key: `secret-key/${organizationId}/${index}/${file.fileName}`,
        mimeType: "image/png",
        size: 1234,
        visibility: visibility ?? "ORGANIZATION",
        createdAt: new Date(createdAt ?? "2026-12-01T10:00:00.000Z"),
      }),
    ),
  });
}

function storeNumberedFiles(caller: Caller, count: number): Promise<void> {
  return storeFiles(
    caller,
    Array.from({ length: count }, (_, index) => ({
      fileName: `file-${index + 1}`,
      createdAt: new Date(Date.UTC(2026, 11, 1, 0, index + 1)).toISOString(),
    })),
  );
}

async function namesFor(caller: Caller, input = {}): Promise<unknown[]> {
  return (await callAs(caller, TOOL, input)).items.map(({ name }) => name);
}

beforeEach(async () => {
  await resetDatabase();
  signOut();
  const anna = await createUser({ email: "anna@a.example" });
  const basia = await createUser({ email: "basia@a.example" });
  const celina = await createUser({ email: "celina@a.example" });
  const createdAt = new Date("2026-01-01T00:00:00.000Z");
  const orgA = await createOrganization({
    name: "Org A",
    createdAt,
    members: [
      { userId: anna.id, role: "owner" },
      { userId: basia.id, role: "member" },
      { userId: celina.id, role: "admin" },
    ],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt,
    members: [
      { userId: anna.id, role: "member" },
      { userId: basia.id, role: "member" },
    ],
  });
  annaInA = { userId: anna.id, organizationId: orgA.id };
  annaInB = { userId: anna.id, organizationId: orgB.id };
  basiaInA = { userId: basia.id, organizationId: orgA.id };
  basiaInB = { userId: basia.id, organizationId: orgB.id };
  celinaInA = { userId: celina.id, organizationId: orgA.id };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the list of files", () => {
  it("has what a member may know about an own file and nothing about its storage", async () => {
    await storeFiles(basiaInA, [
      { id: FIRST, fileName: "logo.png", visibility: "PUBLIC" },
    ]);

    expect(await callAs(basiaInA, TOOL)).toEqual({
      items: [
        {
          id: "0190a000-0000-7000-8000-000000000101",
          name: "logo.png",
          type: "image/png",
          size: 1234,
          purpose: "editor-image",
          createdAt: "2026-12-01T10:00:00.000Z",
          uploadedBy: "basia",
        },
      ],
      hasMore: false,
    });
  });

  it("names nobody for a file whose uploader is gone", async () => {
    await storeFiles(annaInA, [{ fileName: "a.png", uploadedById: null }]);

    expect((await callAs(annaInA, TOOL)).items).toMatchObject([
      { name: "a.png", uploadedBy: null },
    ]);
  });

  it("starts with the newest file, and with the highest id among files of one moment", async () => {
    const noon = "2026-12-01T12:00:00.000Z";
    await storeFiles(annaInA, [
      { id: FIRST, fileName: "noon-1", createdAt: noon },
      { id: THIRD, fileName: "oldest", createdAt: "2026-11-01T00:00:00.000Z" },
      { id: SECOND, fileName: "noon-2", createdAt: noon },
      { fileName: "newest", createdAt: "2026-12-02T00:00:00.000Z" },
    ]);

    expect(await namesFor(annaInA)).toEqual([
      "newest",
      "noon-2",
      "noon-1",
      "oldest",
    ]);
  });

  it("belongs to the organization of the caller, also for one user in two", async () => {
    await storeFiles(annaInA, [{ fileName: "of-a" }]);
    await storeFiles(annaInB, [{ fileName: "of-b" }]);

    expect(await namesFor(annaInA)).toEqual(["of-a"]);
    expect(await namesFor(annaInB)).toEqual(["of-b"]);
  });

  it("is the same in the browser session of the user", async () => {
    await storeFiles(annaInA, [{ fileName: "of-a" }]);
    await storeFiles(annaInB, [{ fileName: "of-b" }]);
    signIn(annaInB);

    const { items } = await callInBrowser(TOOL);

    expect(items).toMatchObject([{ name: "of-b", uploadedBy: "anna" }]);
    expect(items).toHaveLength(1);
  });

  it("is refused without a session, before a file is read", async () => {
    const statements = await statementsOf(() =>
      expect(callInBrowser(TOOL)).rejects.toThrow("NEXT_REDIRECT"),
    );

    expect(readsOf("uploads", statements)).toEqual([]);
  });
});

describe("the files a role may see", () => {
  beforeEach(async () => {
    await storeFiles(annaInA, [
      { fileName: "of-anna", createdAt: "2026-12-03T00:00:00.000Z" },
      {
        fileName: "of-nobody",
        createdAt: "2026-12-02T00:00:00.000Z",
        uploadedById: null,
      },
    ]);
    await storeFiles(basiaInA, [
      {
        fileName: "of-basia",
        createdAt: "2026-12-01T00:00:00.000Z",
        visibility: "PUBLIC",
      },
    ]);
    await storeFiles(basiaInB, [{ fileName: "of-basia-in-b" }]);
  });

  it("are for a member only the own ones in this organization", async () => {
    expect(await namesFor(basiaInA)).toEqual(["of-basia"]);
    expect(await namesFor(basiaInB)).toEqual(["of-basia-in-b"]);
  });

  it("are none for a member who uploaded nothing here, also for the owner of another organization", async () => {
    expect(await callAs(annaInB, TOOL)).toEqual({ items: [], hasMore: false });
  });

  it("are for a member the same in the browser session", async () => {
    signIn(basiaInA);

    const { items, hasMore } = await callInBrowser(TOOL);

    expect(items.map(({ name }) => name)).toEqual(["of-basia"]);
    expect(hasMore).toBe(false);
  });

  it("are for an owner and an admin all of this organization, also one without an uploader", async () => {
    const all = ["of-anna", "of-nobody", "of-basia"];

    expect(await namesFor(annaInA)).toEqual(all);
    expect(await namesFor(celinaInA)).toEqual(all);
  });

  it("change with the role on the next call", async () => {
    const { userId, organizationId } = basiaInA;
    const setRole = (role: string) =>
      prisma.member.updateMany({
        where: { userId, organizationId },
        data: { role },
      });

    await setRole("admin");
    expect(await namesFor(basiaInA)).toEqual([
      "of-anna",
      "of-nobody",
      "of-basia",
    ]);
    await setRole("member");
    expect(await namesFor(basiaInA)).toEqual(["of-basia"]);
  });

  it("are not widened by a field the member adds to the input", async () => {
    expect(
      await namesFor(basiaInA, {
        uploadedById: annaInA.userId,
        organizationId: annaInB.organizationId,
        all: true,
      }),
    ).toEqual(["of-basia"]);
  });
});

describe("a page of files of a member among files of others", () => {
  beforeEach(async () => {
    await storeFiles(basiaInA, [
      { fileName: "basia-6", createdAt: "2026-12-06T00:00:00.000Z" },
      { fileName: "basia-4", createdAt: "2026-12-04T00:00:00.000Z" },
      { fileName: "basia-2", createdAt: "2026-12-02T00:00:00.000Z" },
    ]);
    await storeFiles(annaInA, [
      { fileName: "anna-7", createdAt: "2026-12-07T00:00:00.000Z" },
      { fileName: "anna-5", createdAt: "2026-12-05T00:00:00.000Z" },
      { fileName: "anna-3", createdAt: "2026-12-03T00:00:00.000Z" },
      { fileName: "anna-1", createdAt: "2026-12-01T00:00:00.000Z" },
    ]);
  });

  it.each([
    [{ limit: 2 }, ["basia-6", "basia-4"], true],
    [{ limit: 3 }, ["basia-6", "basia-4", "basia-2"], false],
    [{ limit: 1, offset: 1 }, ["basia-4"], true],
    [{ limit: 2, offset: 2 }, ["basia-2"], false],
    [{ limit: 2, offset: 3 }, [], false],
  ])("%j has %j and hasMore %s", async (input, names, hasMore) => {
    const page = await callAs(basiaInA, TOOL, input);

    expect(page.items.map(({ name }) => name)).toEqual(names);
    expect(page.hasMore).toBe(hasMore);
  });

  it("is chosen by the query itself, not after the read", async () => {
    const statements = await statementsOf(() =>
      callAs(basiaInA, TOOL, { limit: 2, offset: 1 }),
    );

    const reads = readsOf("uploads", statements);
    expect(reads).toHaveLength(1);
    expect(reads.map(pageWindowOf)).toEqual([{ limit: 3, offset: 1 }]);
    expect(reads[0]?.values).toEqual(
      expect.arrayContaining([basiaInA.userId, basiaInA.organizationId]),
    );
  });
});

describe("a page of files", () => {
  it("has 50 of 51 files and says that there are more", async () => {
    await storeNumberedFiles(annaInA, 51);

    const { items, hasMore } = await callAs(annaInA, TOOL);

    expect(items).toHaveLength(50);
    expect(items[0]?.name).toBe("file-51");
    expect(items[49]?.name).toBe("file-2");
    expect(hasMore).toBe(true);
  });

  it("from 50 has the last file and says that there are no more", async () => {
    await storeNumberedFiles(annaInA, 51);

    const { items, hasMore } = await callAs(annaInA, TOOL, { offset: 50 });

    expect(items.map(({ name }) => name)).toEqual(["file-1"]);
    expect(hasMore).toBe(false);
  });

  it("with exactly 50 files says that there are no more, whatever another organization has", async () => {
    await storeNumberedFiles(annaInA, 50);
    await storeNumberedFiles(annaInB, 3);

    const { items, hasMore } = await callAs(annaInA, TOOL);

    expect(items).toHaveLength(50);
    expect(hasMore).toBe(false);
  });

  it("after the end is empty", async () => {
    await storeNumberedFiles(annaInA, 2);

    expect(await callAs(annaInA, TOOL, { offset: 2 })).toEqual({
      items: [],
      hasMore: false,
    });
  });
});

describe("the SQL of the list of files", () => {
  it("reads one row more than the page, and counts, writes and reads no secret", async () => {
    await storeNumberedFiles(annaInA, 5);

    const statements = await statementsOf(() =>
      callAs(annaInA, TOOL, { limit: 2, offset: 1 }),
    );

    const reads = readsOf("uploads", statements);
    expect(reads).toHaveLength(1);
    expect(reads.map(pageWindowOf)).toEqual([{ limit: 3, offset: 1 }]);
    const sql = statements.map(({ text }) => text).join("\n");
    expect(sql).not.toMatch(/\bCOUNT\(/i);
    expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/i);
    expect(sql).not.toContain('"email"');
    expect(sql).not.toContain('"uploads"."key"');
  });
});
