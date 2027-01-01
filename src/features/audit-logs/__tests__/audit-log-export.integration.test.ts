import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: async () => null } },
}));

import type { Prisma } from "@/generated/prisma/client";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { ExportTexts, ListExport } from "@/shared/lib/list/list-export";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { listExports } from "../list-exports";

const GONE_ID = "01a27925-0900-7000-8000-0000000000ff";
const ENGLISH: Record<string, string> = {
  "audit-logs.action-member-invited": "Member invited",
  "audit-logs.action-member-removed": "Member removed",
  "audit-logs.source-system": "System",
  "audit-logs.badge-api": "API",
  "audit-logs.badge-mcp": "AI app",
  "audit-logs.badge-system": "System channel",
};
const texts: ExportTexts = {
  locale: "en",
  text: (key) => {
    const found = ENGLISH[key];
    if (found === undefined) {
      throw new Error(`An unexpected text ${key}`);
    }
    return found;
  },
};

type Cells = Record<string, unknown>;
type Entry = Partial<Prisma.AuditLogUncheckedCreateInput>;

let contextA: OrgContext;
let contextB: OrgContext;
let alex: { id: string };
let root: { id: string };

function entriesExport(): ListExport<unknown> {
  const found = (listExports as readonly unknown[]).find(
    (definition) =>
      (definition as ListExport<unknown>).key === "audit-logs.entries",
  );
  return found as ListExport<unknown>;
}

function contextOf(userId: string, organizationId: string): OrgContext {
  return {
    userId,
    organizationId,
    orgRole: "owner",
    memberRole: "owner",
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
    timezone: "Europe/Warsaw",
  };
}

function fileRows(
  context: OrgContext,
  input: Record<string, string> = {},
): Promise<Cells[]> {
  const { source, columns } = entriesExport();
  return runInRequestOrganization(context, async () => {
    const rows: unknown[] = [];
    for (const group of source.groups(context, input)) {
      rows.push(...(await group.find({ skip: 0, take: 100 })));
    }
    return rows.map((row) =>
      Object.fromEntries(
        columns.map((column) => [
          column.key,
          column.type === "text" ? column.value(row, texts) : column.value(row),
        ]),
      ),
    );
  });
}

async function idsInFile(
  context: OrgContext,
  input: Record<string, string> = {},
): Promise<unknown[]> {
  return (await fileRows(context, input)).map((row) => row["entity-id"]);
}

async function seed(entry: Entry): Promise<void> {
  await prisma.auditLog.create({
    data: {
      organizationId: contextA.organizationId,
      userId: alex.id,
      action: "member.invited",
      entityType: "invitation",
      ...entry,
    },
  });
}

beforeEach(async () => {
  await resetDatabase();
  alex = await createUser({ email: "alex@a.example" });
  root = await createUser({ email: "root@service.example" });
  const bob = await createUser({ email: "bob@b.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: alex.id, role: "owner" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: bob.id, role: "owner" }],
  });
  contextA = contextOf(alex.id, orgA.id);
  contextB = contextOf(bob.id, orgB.id);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the definition of the export of the audit log", () => {
  it("has its module, its permission and the columns in their order", () => {
    const { source, permission, columns } = entriesExport();

    expect(source.module).toBe("audit-logs");
    expect(permission).toBe("audit-logs.export");
    expect(columns.map(({ key, type }) => [key, type])).toEqual([
      ["created-at", "moment"],
      ["action", "text"],
      ["entity-type", "text"],
      ["entity-id", "text"],
      ["actor", "text"],
      ["actor-email", "text"],
      ["impersonator", "text"],
      ["channel", "text"],
      ["service-mode", "yes-no"],
    ]);
  });
});

describe("a row of the audit log in a file", () => {
  it("has texts in place of codes", async () => {
    await seed({
      entityId: "inv-1",
      createdAt: new Date("2026-03-01T10:20:30.000Z"),
    });

    expect(await fileRows(contextA)).toEqual([
      {
        "created-at": new Date("2026-03-01T10:20:30.000Z"),
        action: "Member invited",
        "entity-type": "invitation",
        "entity-id": "inv-1",
        actor: "alex",
        "actor-email": "alex@a.example",
        impersonator: null,
        channel: null,
        "service-mode": false,
      },
    ]);
  });

  it("without a person has the system as the actor and no address", async () => {
    await seed({ userId: null, serviceMode: true });

    expect(await fileRows(contextA)).toMatchObject([
      {
        "entity-id": null,
        actor: "System",
        "actor-email": null,
        impersonator: null,
        "service-mode": true,
      },
    ]);
  });

  it("keeps the code of an action that no module declares", async () => {
    await seed({ action: "crm.deal_won" });

    expect(await fileRows(contextA)).toMatchObject([
      { action: "crm.deal_won" },
    ]);
  });

  it("names the person who acted as the actor", async () => {
    await seed({ impersonatedBy: root.id });

    expect(await fileRows(contextA)).toMatchObject([
      { actor: "alex", "actor-email": "alex@a.example", impersonator: "root" },
    ]);
  });

  it("has the id of an impersonator whose account is gone", async () => {
    await seed({ impersonatedBy: GONE_ID });

    expect(await fileRows(contextA)).toMatchObject([
      { actor: "alex", impersonator: "01a27925-0900-7000-8000-0000000000ff" },
    ]);
  });

  it.each([
    ["WEB", null],
    ["API", "API"],
    ["MCP", "AI app"],
    ["SYSTEM", "System channel"],
  ] as const)("from the channel %s says %s", async (channel, text) => {
    await seed({ channel });

    expect(await fileRows(contextA)).toMatchObject([{ channel: text }]);
  });
});

describe("the filters of the page in the file of the audit log", () => {
  beforeEach(async () => {
    await seed({
      entityId: "first",
      createdAt: new Date("2026-03-01T22:59:59.000Z"),
    });
    await seed({
      entityId: "second",
      action: "member.removed",
      createdAt: new Date("2026-03-01T23:00:00.000Z"),
    });
    await seed({
      entityId: "third",
      userId: root.id,
      createdAt: new Date("2026-03-02T22:59:59.000Z"),
    });
    await seed({
      entityId: "fourth",
      userId: null,
      createdAt: new Date("2026-03-02T23:00:00.000Z"),
    });
  });

  it("show the newest entries first without an address", async () => {
    expect(await idsInFile(contextA)).toEqual([
      "fourth",
      "third",
      "second",
      "first",
    ]);
  });

  it("choose the action", async () => {
    expect(await idsInFile(contextA, { action: "member.removed" })).toEqual([
      "second",
    ]);
  });

  it("choose the person", async () => {
    expect(await idsInFile(contextA, { userId: root.id })).toEqual(["third"]);
  });

  it("choose the days in the timezone of the organization", async () => {
    expect(
      await idsInFile(contextA, { from: "2026-03-02", to: "2026-03-02" }),
    ).toEqual(["third", "second"]);
    expect(await idsInFile(contextA, { from: "2026-03-03" })).toEqual([
      "fourth",
    ]);
    expect(await idsInFile(contextA, { to: "2026-03-01" })).toEqual(["first"]);
  });

  it("sort the entries", async () => {
    expect(
      await idsInFile(contextA, { sortBy: "createdAt", sortDir: "asc" }),
    ).toEqual(["first", "second", "third", "fourth"]);
    expect(
      (await idsInFile(contextA, { sortBy: "action", sortDir: "desc" }))[0],
    ).toBe("second");
  });

  it("do not count the page", async () => {
    expect(await idsInFile(contextA, { page: "2", pageSize: "10" })).toEqual([
      "fourth",
      "third",
      "second",
      "first",
    ]);
  });
});

describe("two organizations and the file of the audit log", () => {
  beforeEach(async () => {
    await seed({ entityId: "of-a" });
    await seed({ organizationId: contextB.organizationId, entityId: "of-b" });
  });

  it("give each one only its entries", async () => {
    expect(await idsInFile(contextA)).toEqual(["of-a"]);
    expect(await idsInFile(contextB)).toEqual(["of-b"]);
  });

  it("give nothing for a record or a person of the other one", async () => {
    expect(await idsInFile(contextA, { entityId: "of-b" })).toEqual([]);
    expect(
      await idsInFile(contextA, {
        organizationId: contextB.organizationId,
        entityId: "of-b",
      }),
    ).toEqual([]);
  });
});
