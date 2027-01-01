import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "next-intl/server",
  async () => (await import("../../__tests__/export-intl-fixture")).exportIntl,
);
vi.mock(
  "@/i18n/load-messages",
  async () =>
    (await import("../../__tests__/export-intl-fixture")).exportMessages,
);

import type { Prisma } from "@/generated/prisma/client";
import { defineDataScope } from "@/shared/lib/auth/data-scope";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import {
  defineListExport,
  defineListSource,
  type ListExport,
} from "@/shared/lib/list/list-export";
import type { PageWindow } from "@/shared/lib/list/load-page";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import {
  createInvitation,
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { exportList } from "../export-list";

type Person = Prisma.MemberGetPayload<{ include: { user: true } }>;

interface AuditRow {
  userId: string;
  serviceMode: boolean;
  impersonatedBy: string | null;
  newData: unknown;
}

const hasAuditLogs = fs.existsSync(
  path.join(process.cwd(), "src/features/audit-logs/module.ts"),
);

let contextA: OrgContext;
let contextB: OrgContext;
let memberOfA: OrgContext;
let rootId: string;
let windows: Record<"owners" | "members", PageWindow[]>;

function searchOf(input: unknown): string {
  return (input as { search?: string }).search ?? "";
}

function peopleGroup(
  organizationId: string,
  search: string,
  role?: "owner" | "member",
) {
  const where: Prisma.MemberWhereInput = {
    organizationId,
    role,
    user: { email: { contains: search } },
  };
  return {
    count: () => prisma.member.count({ where }),
    find: (window: PageWindow) => {
      if (role !== undefined) {
        windows[`${role}s`].push(window);
      }
      return prisma.member.findMany({
        where,
        include: { user: true },
        orderBy: { user: { email: "desc" } },
        ...window,
      });
    },
  };
}

function peopleExport(
  groups: ListExport<Person>["source"]["groups"],
  maxRows?: number,
): ListExport<Person> {
  return defineListExport<Person>({
    key: "organizations.people",
    source: defineListSource<Person>({ module: "organizations", groups }),
    permission: "organizations.view-members",
    columns: [
      { key: "email", type: "text", value: ({ user }) => user.email },
      { key: "owner", type: "yes-no", value: ({ role }) => role === "owner" },
      { key: "joined", type: "moment", value: ({ createdAt }) => createdAt },
    ],
    maxRows,
  });
}

function allPeople(maxRows?: number) {
  return peopleExport(
    ({ organizationId }, input) => [
      peopleGroup(organizationId, searchOf(input)),
    ],
    maxRows,
  );
}

function ownersThenMembers(maxRows: number) {
  return peopleExport(
    ({ organizationId }, input) => [
      peopleGroup(organizationId, searchOf(input), "owner"),
      peopleGroup(organizationId, searchOf(input), "member"),
    ],
    maxRows,
  );
}

const inviteScope = defineDataScope({
  model: "Invitation",
  everyRecord: "organizations.view-members",
  own: ({ userId }) => ({ inviterId: userId }),
});

const invites = defineListExport<{ email: string }>({
  key: "organizations.invites",
  source: defineListSource<{ email: string }>({
    module: "organizations",
    groups: (context) => {
      const where = inviteScope.where(context, {
        organizationId: context.organizationId,
      });
      return [
        {
          count: () => prisma.invitation.count({ where }),
          find: (window) =>
            prisma.invitation.findMany({
              where,
              orderBy: { email: "asc" },
              ...window,
            }),
        },
      ];
    },
  }),
  permission: "organizations.view-members",
  columns: [{ key: "email", type: "text", value: ({ email }) => email }],
});

function contextOf(
  userId: string,
  organizationId: string,
  change: Partial<OrgContext> = {},
): OrgContext {
  return {
    userId,
    organizationId,
    orgRole: "owner",
    memberRole: "owner",
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
    timezone: "Europe/Warsaw",
    ...change,
  };
}

function run<Row>(
  definition: ListExport<Row>,
  context: OrgContext,
  input: Record<string, string | string[]> = {},
  locale: "en" | "pl" = "en",
) {
  return runInRequestOrganization(context, () =>
    exportList({
      definition: definition as ListExport<unknown>,
      context,
      format: "csv",
      locale,
      input,
    }),
  );
}

type Result = Awaited<ReturnType<typeof run>>;

function linesOf(result: Result): string[] {
  return result.ok
    ? Buffer.from(result.file).toString("utf8").split("\r\n")
    : [`refused over ${result.maxRows}`];
}

function firstCells(result: Result): string[] {
  return linesOf(result)
    .slice(1, -1)
    .map((line) => line.split(",")[0] ?? "");
}

function auditRows(context: OrgContext): Promise<AuditRow[]> {
  // WHY: the auditLog model exists only with the audit-logs module; projects without it still type-check.
  const { auditLog } = prisma as unknown as {
    auditLog: { findMany(args: unknown): Promise<AuditRow[]> };
  };
  return auditLog.findMany({
    where: {
      organizationId: context.organizationId,
      action: "list-export.downloaded",
    },
    orderBy: { id: "asc" },
  });
}

beforeEach(async () => {
  await resetDatabase();
  windows = { owners: [], members: [] };
  const ann = await createUser({ email: "ann@a.example" });
  const adam = await createUser({ email: "adam@a.example" });
  const ben = await createUser({ email: "ben@a.example" });
  const cleo = await createUser({ email: "cleo@a.example" });
  const bob = await createUser({ email: "ann@b.example" });
  rootId = (
    await createUser({ email: "root@service.example", role: "superadmin" })
  ).id;
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: ann.id, role: "owner" },
      { userId: adam.id, role: "owner" },
      { userId: ben.id, role: "member" },
      { userId: cleo.id, role: "member" },
    ],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: bob.id, role: "owner" }],
  });
  await prisma.member.updateMany({
    where: { organizationId: orgA.id },
    data: { createdAt: new Date("2026-01-01T23:30:00.000Z") },
  });
  const expiresAt = new Date("2027-06-30T00:00:00.000Z");
  await createInvitation({
    organizationId: orgA.id,
    inviterId: ann.id,
    email: "by-ann@x.example",
    expiresAt,
  });
  await createInvitation({
    organizationId: orgA.id,
    inviterId: ben.id,
    email: "by-ben@x.example",
    expiresAt,
  });
  await createInvitation({
    organizationId: orgB.id,
    inviterId: bob.id,
    email: "by-bob@x.example",
    expiresAt,
  });
  contextA = contextOf(ann.id, orgA.id);
  contextB = contextOf(bob.id, orgB.id);
  memberOfA = contextOf(ben.id, orgA.id, {
    orgRole: "member",
    memberRole: "member",
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the rows of an export", () => {
  it("are all that fit the search, in the order of the list and the timezone of the organization", async () => {
    const result = await run(allPeople(), contextA, { search: "n@a" });

    expect(linesOf(result)).toEqual([
      "\uFEFFE-mail,Owner,Joined",
      "ben@a.example,No,2026-01-02 00:30",
      "ann@a.example,Yes,2026-01-02 00:30",
      "",
    ]);
  });

  it("have the texts of the asked language", async () => {
    const result = await run(allPeople(), contextA, { search: "n@a" }, "pl");

    expect(linesOf(result)).toEqual([
      "\uFEFFE-mail;Właściciel;Dołączenie",
      "ben@a.example;Nie;2026-01-02 00:30",
      "ann@a.example;Tak;2026-01-02 00:30",
      "",
    ]);
    expect(result).toMatchObject({
      name: expect.stringMatching(
        /^attachment; filename="osoby-\d{4}-\d{2}-\d{2}\.csv"; filename\*=UTF-8''osoby-/,
      ),
    });
  });

  it.each([
    ["en", "en Customer Ben"],
    ["pl", "pl Klient Ben"],
  ] as const)(
    "read the texts of any feature by a full key in %s",
    async (locale, line) => {
      const source = allPeople().source;
      const translated = defineListExport<Person>({
        key: "organizations.people",
        source,
        permission: "organizations.view-members",
        columns: [
          {
            key: "email",
            type: "text",
            value: (_row, { locale: language, text }) =>
              `${language} ${text("customers.role.of", { name: "Ben" })}`,
          },
        ],
      });

      expect(
        linesOf(await run(translated, contextA, { search: "ben" }, locale)),
      ).toEqual(["\uFEFFE-mail", line, ""]);
    },
  );

  it("are only those of the organization of the person", async () => {
    expect(firstCells(await run(allPeople(), contextA))).toEqual([
      "cleo@a.example",
      "ben@a.example",
      "ann@a.example",
      "adam@a.example",
    ]);
    expect(firstCells(await run(allPeople(), contextB))).toEqual([
      "ann@b.example",
    ]);
  });

  it("are only the own ones of a person in a list with a data scope", async () => {
    expect(firstCells(await run(invites, memberOfA))).toEqual([
      "by-ben@x.example",
    ]);
    expect(firstCells(await run(invites, contextA))).toEqual([
      "by-ann@x.example",
      "by-ben@x.example",
    ]);
    expect(firstCells(await run(invites, contextB))).toEqual([
      "by-bob@x.example",
    ]);
  });
});

describe("the limit of an export", () => {
  it("lets through as many rows as it says and refuses one more", async () => {
    expect(firstCells(await run(allPeople(4), contextA))).toHaveLength(4);
    expect(await run(allPeople(3), contextA)).toEqual({
      ok: false,
      maxRows: 3,
    });
  });

  it("counts two groups together and asks the second one only for the rest", async () => {
    const result = await run(ownersThenMembers(4), contextA);

    expect(firstCells(result)).toEqual([
      "ann@a.example",
      "adam@a.example",
      "cleo@a.example",
      "ben@a.example",
    ]);
    expect(windows).toEqual({
      owners: [{ skip: 0, take: 5 }],
      members: [{ skip: 0, take: 3 }],
    });
  });

  it("refuses two groups that are over it only together", async () => {
    expect(await run(ownersThenMembers(3), contextA)).toEqual({
      ok: false,
      maxRows: 3,
    });
    expect(windows.members).toEqual([{ skip: 0, take: 2 }]);
  });

  it("asks the second group for one row when the first one has exactly the limit", async () => {
    expect(await run(ownersThenMembers(2), contextA)).toEqual({
      ok: false,
      maxRows: 2,
    });
    expect(windows.members).toEqual([{ skip: 0, take: 1 }]);
  });

  it("does not ask the second group when the first one is over it", async () => {
    expect(await run(ownersThenMembers(1), contextA)).toEqual({
      ok: false,
      maxRows: 1,
    });
    expect(windows).toEqual({
      owners: [{ skip: 0, take: 2 }],
      members: [],
    });
  });
});

describe.skipIf(!hasAuditLogs)("the change log of an export", () => {
  it("gets one entry in the organization of the person", async () => {
    await run(allPeople(), contextA, { search: "n@a" });

    const rows = await auditRows(contextA);
    expect(JSON.stringify(rows)).toContain('"organizations.people"');
    expect(rows).toMatchObject([
      {
        userId: contextA.userId,
        serviceMode: false,
        impersonatedBy: null,
        newData: {
          format: "csv",
          rows: 2,
          filters: { search: "n@a" },
        },
      },
    ]);
    expect(await auditRows(contextB)).toEqual([]);
  });

  it("says that it was service mode", async () => {
    await run(
      allPeople(),
      contextOf(rootId, contextB.organizationId, {
        userRole: "superadmin",
        serviceMode: true,
      }),
    );

    expect(await auditRows(contextB)).toMatchObject([
      { userId: rootId, serviceMode: true, impersonatedBy: null },
    ]);
  });

  it("names the admin who acts as another person", async () => {
    await run(allPeople(), { ...contextA, impersonatedBy: rootId });

    expect(await auditRows(contextA)).toMatchObject([
      { userId: contextA.userId, serviceMode: false, impersonatedBy: rootId },
    ]);
  });

  it("gets no entry after a refusal", async () => {
    await run(allPeople(3), contextA);

    expect(await auditRows(contextA)).toEqual([]);
  });

  it("gets no entry when the query fails", async () => {
    const broken = peopleExport(() => [
      {
        count: () => Promise.resolve(1),
        find: () => Promise.reject(new Error("db down")),
      },
    ]);

    await expect(run(broken, contextA)).rejects.toThrow("db down");
    expect(await auditRows(contextA)).toEqual([]);
  });
});
