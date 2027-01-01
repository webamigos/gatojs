import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    organizationRoles: {
      accountant: {
        base: "member",
        label: { en: "Accountant", pl: "Księgowy" },
        permissions: [],
      },
    },
  },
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

const ENGLISH: Record<string, string> = {
  "organizations.role.owner": "Owner",
  "organizations.role.admin": "Admin",
  "organizations.role.member": "Member",
  "organizations.role-unknown": "{role} (removed role, acts as Member)",
  "organizations.member-status-active": "Active",
  "organizations.member-suspended": "Suspended",
};

function textsIn(locale: string): ExportTexts {
  return {
    locale,
    text: (key, values = {}) => {
      const found = ENGLISH[key];
      if (found === undefined) {
        throw new Error(`An unexpected text ${key}`);
      }
      return found.replace("{role}", values.role ?? "?");
    },
  };
}

interface Person {
  name: string;
  role?: string;
  joinedAt: string;
  banned?: boolean;
  banExpires?: Date;
}

type Cells = Record<string, unknown>;

let contextA: OrgContext;
let contextB: OrgContext;

function membersExport(): ListExport<unknown> {
  const found = (listExports as readonly unknown[]).find(
    (definition) =>
      (definition as ListExport<unknown>).key === "organizations.members",
  );
  return found as ListExport<unknown>;
}

function fileRows(
  context: OrgContext,
  input: Record<string, string> = {},
  locale = "en",
): Promise<Cells[]> {
  const { source, columns } = membersExport();
  const texts = textsIn(locale);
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

async function namesInFile(
  context: OrgContext,
  input: Record<string, string> = {},
): Promise<unknown[]> {
  return (await fileRows(context, input)).map(({ name }) => name);
}

async function addMember(
  { organizationId }: OrgContext,
  { name, role = "member", joinedAt, banned = false, banExpires }: Person,
): Promise<void> {
  const { id } = await createUser({
    email: `${name.toLowerCase()}@example.test`,
  });
  await prisma.user.update({
    where: { id },
    data: { name, banned, banExpires },
  });
  await prisma.member.create({
    data: { organizationId, userId: id, role, createdAt: new Date(joinedAt) },
  });
}

async function organizationContext(name: string): Promise<OrgContext> {
  const { id } = await createOrganization({
    name,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [],
  });
  return {
    userId: "01a27925-0900-7000-8000-000000000001",
    organizationId: id,
    orgRole: "owner",
    memberRole: "owner",
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
    timezone: "Europe/Warsaw",
  };
}

beforeEach(async () => {
  await resetDatabase();
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2026-06-15T12:00:00.000Z"),
  });
  contextA = await organizationContext("Org A");
  contextB = await organizationContext("Org B");
  await addMember(contextA, {
    name: "Cid",
    role: "owner",
    joinedAt: "2026-02-01T23:30:00.000Z",
    banned: true,
    banExpires: new Date("2026-06-14T12:00:00.000Z"),
  });
  await addMember(contextA, {
    name: "Ann",
    role: "accountant",
    joinedAt: "2026-02-02T00:00:00.000Z",
    banned: true,
  });
  await addMember(contextA, {
    name: "Dan",
    role: "admin",
    joinedAt: "2026-02-03T00:00:00.000Z",
  });
  await addMember(contextA, {
    name: "Bob",
    role: "treasurer",
    joinedAt: "2026-02-04T00:00:00.000Z",
    banned: true,
    banExpires: new Date("2026-06-16T12:00:00.000Z"),
  });
  await addMember(contextB, {
    name: "Eva",
    role: "owner",
    joinedAt: "2026-02-05T00:00:00.000Z",
    banned: true,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the definition of the export of the members", () => {
  it("has its module, its permission and the columns in their order", () => {
    const { source, permission, columns } = membersExport();

    expect(source.module).toBe("organizations");
    expect(permission).toBe("organizations.export-members");
    expect(columns.map(({ key, type }) => [key, type])).toEqual([
      ["name", "text"],
      ["email", "text"],
      ["role", "text"],
      ["status", "text"],
      ["joined-at", "moment"],
    ]);
  });
});

describe("the members in a file", () => {
  it("have the texts of the role and of the status, the oldest first", async () => {
    expect(await fileRows(contextA)).toEqual([
      {
        name: "Cid",
        email: "cid@example.test",
        role: "Owner",
        status: "Active",
        "joined-at": new Date("2026-02-01T23:30:00.000Z"),
      },
      {
        name: "Ann",
        email: "ann@example.test",
        role: "Accountant",
        status: "Suspended",
        "joined-at": new Date("2026-02-02T00:00:00.000Z"),
      },
      {
        name: "Dan",
        email: "dan@example.test",
        role: "Admin",
        status: "Active",
        "joined-at": new Date("2026-02-03T00:00:00.000Z"),
      },
      {
        name: "Bob",
        email: "bob@example.test",
        role: "treasurer (removed role, acts as Member)",
        status: "Suspended",
        "joined-at": new Date("2026-02-04T00:00:00.000Z"),
      },
    ]);
  });

  it("have the name of a custom role in the language of the file", async () => {
    expect(await fileRows(contextA, { search: "ann" }, "pl")).toMatchObject([
      { name: "Ann", role: "Księgowy" },
    ]);
  });

  it("sorted by the status are the active ones and then the suspended ones", async () => {
    expect(
      (await fileRows(contextA, { sortBy: "status", sortDir: "asc" })).map(
        ({ name, status }) => [name, status],
      ),
    ).toEqual([
      ["Dan", "Active"],
      ["Cid", "Active"],
      ["Bob", "Suspended"],
      ["Ann", "Suspended"],
    ]);
  });

  it("sorted by the status from the end start with the suspended ones", async () => {
    expect(
      await namesInFile(contextA, { sortBy: "status", sortDir: "desc" }),
    ).toEqual(["Bob", "Ann", "Dan", "Cid"]);
  });

  it("can be only the suspended ones", async () => {
    expect(await namesInFile(contextA, { status: "suspended" })).toEqual([
      "Ann",
      "Bob",
    ]);
    expect(
      await namesInFile(contextA, { status: "suspended", sortBy: "status" }),
    ).toEqual(["Bob", "Ann"]);
  });

  it("follow the search and the order of the page, and not its number", async () => {
    expect(
      await namesInFile(contextA, {
        sortBy: "name",
        sortDir: "desc",
        page: "3",
        pageSize: "25",
      }),
    ).toEqual(["Dan", "Cid", "Bob", "Ann"]);
    expect(await namesInFile(contextA, { search: "cid@" })).toEqual(["Cid"]);
  });
});

describe("two organizations and the file of the members", () => {
  it("give each one only its people", async () => {
    expect(await namesInFile(contextB)).toEqual(["Eva"]);
    expect(await namesInFile(contextA)).not.toContain("Eva");
  });

  it.each<Record<string, string>>([
    { search: "eva" },
    { search: "eva", sortBy: "status" },
    { search: "eva", status: "suspended" },
  ])("give nothing of the other one for %j", async (input) => {
    expect(
      await namesInFile(contextA, {
        ...input,
        organizationId: contextB.organizationId,
      }),
    ).toEqual([]);
  });
});
