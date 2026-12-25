import type { PermissionKey } from "@/extension-points.generated";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { createFakePrisma } from "@/test/fake-prisma";
import type { RequestPrincipal } from "../request-principal";
import { fixtureModules } from "./member-role-fixture";

export const ANNA = "user-anna";
export const BASIA = "user-basia";
export const ORG_A = "org-a";
export const ORG_B = "org-b";
export const CID = "0190a000-0000-7000-8000-000000000001";

export const MANAGE_SETTINGS: PermissionKey = "organizations.manage-settings";
export const UNDECLARED_PERMISSION = "nobody.declared-this" as PermissionKey;

export const principalModules: ModuleDef[] = [
  ...fixtureModules,
  {
    key: "audit-logs",
    nav: [],
    routePrefixes: ["/audit-log"],
    roles: ["owner", "admin"],
  },
  {
    key: "users",
    nav: [],
    routePrefixes: ["/admin/users"],
    adminOnly: true,
  },
];

export const database = createFakePrisma({
  users: [],
  organizations: [],
  members: [],
  sessions: [],
});

const workingMember = database.prisma.member;

const READ_MODELS = ["member", "organization", "user"] as const;
const READS = [
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "findUnique",
  "findUniqueOrThrow",
  "count",
] as const;

export function databaseReads(): string[] {
  return READ_MODELS.flatMap((model) =>
    READS.flatMap((read) =>
      database.prisma[model][read].mock.calls.map(() => model),
    ),
  );
}

export function forgetDatabaseReads(): void {
  for (const model of READ_MODELS) {
    for (const read of READS) {
      database.prisma[model][read].mockClear();
    }
  }
}

export function failMemberReads(error: Error): void {
  const fail = async () => {
    throw error;
  };
  Object.assign(database.prisma, {
    member: {
      ...workingMember,
      findFirst: fail,
      findUnique: fail,
      findMany: fail,
    },
  });
}

export function seedDatabase(): void {
  Object.assign(database.prisma, { member: workingMember });
  forgetDatabaseReads();
  database.tables.users = [
    { id: ANNA, role: "superadmin", banned: false, banExpires: null },
    { id: BASIA, role: "user", banned: false, banExpires: null },
  ];
  database.tables.organizations = [
    { id: ORG_A, name: "A", timezone: "Europe/Warsaw" },
    { id: ORG_B, name: "B", timezone: "America/New_York" },
  ];
  database.tables.members = [
    { id: "m-1", organizationId: ORG_A, userId: ANNA, role: "owner" },
    { id: "m-2", organizationId: ORG_B, userId: ANNA, role: "member" },
    { id: "m-3", organizationId: ORG_A, userId: BASIA, role: "admin" },
  ];
}

export function setMemberRole(userId: string, role: string): void {
  database.tables.members = database.tables.members.map((member) =>
    member.organizationId === ORG_A && member.userId === userId
      ? { ...member, role }
      : member,
  );
}

export function removeMember(userId: string): void {
  database.tables.members = database.tables.members.filter(
    (member) => !(member.organizationId === ORG_A && member.userId === userId),
  );
}

export function addMember(userId: string, role: string): void {
  database.tables.members = [
    ...database.tables.members,
    { id: "m-9", organizationId: ORG_A, userId, role },
  ];
}

export function banUser(userId: string, banExpires: Date | null = null): void {
  database.tables.users = database.tables.users.map((user) =>
    user.id === userId ? { ...user, banned: true, banExpires } : user,
  );
}

export function basiaInA(
  overrides: Partial<RequestPrincipal> = {},
): RequestPrincipal {
  return {
    channel: "mcp",
    userId: BASIA,
    organizationId: ORG_A,
    accountRole: "user",
    credentialId: "client-1",
    scopes: ["mcp:read"],
    correlationId: CID,
    ...overrides,
  };
}

export function annaSession(activeOrganizationId: string = ORG_B) {
  return {
    user: { id: ANNA, name: "Anna", role: "superadmin" },
    session: {
      id: "session-anna",
      activeOrganizationId,
      impersonatedBy: null,
      expiresAt: new Date("2999-01-01T00:00:00.000Z"),
    },
  };
}
