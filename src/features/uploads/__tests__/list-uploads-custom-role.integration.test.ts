import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    organizationRoles: {
      archivist: {
        base: "member",
        label: { en: "Archivist", pl: "Archiwista" },
        permissions: ["uploads.view-all"],
      },
      accountant: {
        base: "member",
        label: { en: "Accountant", pl: "Księgowa" },
        permissions: ["uploads.delete-others"],
      },
    },
  },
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
  signOut,
  type Caller,
} from "@/shared/lib/mcp-tools/__tests__/tool-caller-fixture";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

let archivist: Caller;
let accountant: Caller;

async function storeFile(
  organizationId: string,
  uploadedById: string | null,
  fileName: string,
  createdAt: string,
): Promise<void> {
  await prisma.upload.create({
    data: {
      organizationId,
      uploadedById,
      fileName,
      createdAt: new Date(createdAt),
      purpose: "editor-image",
      key: `secret-key/${organizationId}/${fileName}`,
      mimeType: "image/png",
      size: 1234,
      visibility: "ORGANIZATION",
    },
  });
}

async function namesFor(caller: Caller): Promise<unknown[]> {
  return (await callAs(caller, "uploads.list")).items.map(({ name }) => name);
}

beforeEach(async () => {
  await resetDatabase();
  signOut();
  const { id: ownerId } = await createUser({ email: "owner@a.example" });
  const { id: archivistId } = await createUser({ email: "arch@a.example" });
  const { id: accountantId } = await createUser({ email: "acc@a.example" });
  const createdAt = new Date("2026-01-01T00:00:00.000Z");
  const { id: organizationId } = await createOrganization({
    name: "Org A",
    createdAt,
    members: [{ userId: ownerId, role: "owner" }],
  });
  const { id: otherId } = await createOrganization({
    name: "Org B",
    createdAt,
    members: [{ userId: ownerId, role: "owner" }],
  });
  await prisma.member.createMany({
    data: [
      { organizationId, userId: archivistId, role: "archivist" },
      { organizationId, userId: accountantId, role: "accountant" },
      { organizationId: otherId, userId: archivistId, role: "archivist" },
    ],
  });
  archivist = { userId: archivistId, organizationId };
  accountant = { userId: accountantId, organizationId };
  await storeFile(organizationId, ownerId, "of-owner", "2026-12-03T00:00:00Z");
  await storeFile(organizationId, null, "of-nobody", "2026-12-02T00:00:00Z");
  await storeFile(
    organizationId,
    accountantId,
    "of-accountant",
    "2026-12-01T00:00:00Z",
  );
  await storeFile(otherId, archivistId, "of-b", "2026-12-04T00:00:00Z");
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the list of files for a role of the project", () => {
  it("has every file of this organization when the role grants uploads.view-all", async () => {
    expect(await namesFor(archivist)).toEqual([
      "of-owner",
      "of-nobody",
      "of-accountant",
    ]);
  });

  it("has only the own files when the role grants another permission of the module", async () => {
    expect(await namesFor(accountant)).toEqual(["of-accountant"]);
  });
});
