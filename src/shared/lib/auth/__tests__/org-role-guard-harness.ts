import { orgRoleGuardPlugin } from "../org-role-guard-plugin";

export interface StoredMember {
  id: string;
  organizationId: string;
  userId: string;
  role: string;
}

export interface GuardSession {
  user: { id: string; role: string };
  session: { id: string; userId: string; activeOrganizationId: string | null };
}

type Row = Record<string, unknown>;

interface AdapterWhere {
  field: string;
  value: unknown;
  operator?: string;
  connector?: "AND" | "OR";
}

interface Hook {
  matcher: (context: { path?: string }) => boolean;
  handler: (ctx: Record<string, unknown>) => Promise<unknown>;
}

export interface StoredInvitation {
  id: string;
  organizationId: string;
  email: string;
  role: string;
  status: string;
  expiresAt: Date;
  inviterId: string;
}

export const guardDatabase = {
  members: [] as StoredMember[],
  organizations: [] as Array<{ id: string; name: string; slug: string }>,
  invitations: [] as StoredInvitation[],
  failing: false,
  reads: 0,
};

export function resetGuardDatabase(): void {
  guardDatabase.members = [];
  guardDatabase.organizations = [];
  guardDatabase.invitations = [];
  guardDatabase.failing = false;
  guardDatabase.reads = 0;
}

function tableOf(model: string): Row[] {
  if (model === "member" || model === "members") {
    return guardDatabase.members as unknown as Row[];
  }
  if (model === "organization" || model === "organizations") {
    return guardDatabase.organizations as unknown as Row[];
  }
  if (model === "invitation" || model === "invitations") {
    return guardDatabase.invitations as unknown as Row[];
  }
  return [];
}

function assertReachable(): void {
  guardDatabase.reads += 1;
  if (guardDatabase.failing) {
    throw new Error("database unavailable");
  }
}

function compare(actual: unknown, expected: unknown): number {
  const left = actual instanceof Date ? actual.getTime() : Number(actual);
  const right =
    expected instanceof Date ? expected.getTime() : Number(expected);
  return left - right;
}

function matchesCondition(
  actual: unknown,
  condition: Record<string, unknown>,
): boolean {
  const insensitive = condition.mode === "insensitive";
  const normalize = (value: unknown) =>
    insensitive && typeof value === "string" ? value.toLowerCase() : value;
  return Object.entries(condition).every(([operator, expected]) => {
    switch (operator) {
      case "mode":
        return true;
      case "equals":
        return normalize(actual) === normalize(expected);
      case "in":
        return (expected as unknown[])
          .map(normalize)
          .includes(normalize(actual));
      case "not":
        return normalize(actual) !== normalize(expected);
      case "gt":
        return compare(actual, expected) > 0;
      case "gte":
        return compare(actual, expected) >= 0;
      case "lt":
        return compare(actual, expected) < 0;
      case "lte":
        return compare(actual, expected) <= 0;
      default:
        throw new Error(`unsupported condition ${operator}`);
    }
  });
}

function matchesClause(row: Row, clause: AdapterWhere): boolean {
  const actual = row[clause.field];
  switch (clause.operator ?? "eq") {
    case "eq":
      return actual === clause.value;
    case "ne":
      return actual !== clause.value;
    case "in":
      return Array.isArray(clause.value) && clause.value.includes(actual);
    case "not_in":
      return Array.isArray(clause.value) && !clause.value.includes(actual);
    case "gt":
      return compare(actual, clause.value) > 0;
    case "gte":
      return compare(actual, clause.value) >= 0;
    case "lt":
      return compare(actual, clause.value) < 0;
    case "lte":
      return compare(actual, clause.value) <= 0;
    default:
      throw new Error(`unsupported operator ${clause.operator}`);
  }
}

function matchesAdapterWhere(row: Row, where: AdapterWhere[] = []): boolean {
  if (where.length === 0) {
    return true;
  }
  const ors = where.filter((clause) => clause.connector === "OR");
  const ands = where.filter((clause) => clause.connector !== "OR");
  const andOk = ands.every((clause) => matchesClause(row, clause));
  const orOk =
    ors.length === 0 || ors.some((clause) => matchesClause(row, clause));
  return andOk && orOk;
}

function matchesPrismaValue(actual: unknown, expected: unknown): boolean {
  if (expected instanceof Date) {
    return actual instanceof Date && actual.getTime() === expected.getTime();
  }
  if (typeof expected === "object" && expected !== null) {
    return matchesCondition(actual, expected as Record<string, unknown>);
  }
  return actual === expected;
}

function matchesPrismaWhere(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (expected === undefined) {
      return true;
    }
    if (key === "AND") {
      return (expected as Row[]).every((part) => matchesPrismaWhere(row, part));
    }
    if (key === "OR") {
      return (expected as Row[]).some((part) => matchesPrismaWhere(row, part));
    }
    if (key === "organizationId_userId") {
      return matchesPrismaWhere(row, expected as Row);
    }
    return matchesPrismaValue(row[key], expected);
  });
}

function refuseWrite(): never {
  throw new Error("the role guard must not write");
}

export const fakeAdapter = {
  findOne: async ({
    model,
    where,
  }: {
    model: string;
    where?: AdapterWhere[];
  }) => {
    assertReachable();
    return (
      tableOf(model).find((row) => matchesAdapterWhere(row, where)) ?? null
    );
  },
  findMany: async ({
    model,
    where,
  }: {
    model: string;
    where?: AdapterWhere[];
  }) => {
    assertReachable();
    return tableOf(model).filter((row) => matchesAdapterWhere(row, where));
  },
  count: async ({
    model,
    where,
  }: {
    model: string;
    where?: AdapterWhere[];
  }) => {
    assertReachable();
    return tableOf(model).filter((row) => matchesAdapterWhere(row, where))
      .length;
  },
  create: refuseWrite,
  update: refuseWrite,
  updateMany: refuseWrite,
  delete: refuseWrite,
  deleteMany: refuseWrite,
};

function prismaModel(model: string) {
  const first = async ({ where }: { where?: Row } = {}) => {
    assertReachable();
    return tableOf(model).find((row) => matchesPrismaWhere(row, where)) ?? null;
  };
  const orThrow = async (args: { where?: Row } = {}) => {
    const row = await first(args);
    if (row === null) {
      throw new Error("not found");
    }
    return row;
  };
  return {
    findFirst: first,
    findUnique: first,
    findFirstOrThrow: orThrow,
    findUniqueOrThrow: orThrow,
    findMany: async ({ where }: { where?: Row } = {}) => {
      assertReachable();
      return tableOf(model).filter((row) => matchesPrismaWhere(row, where));
    },
    count: async ({ where }: { where?: Row } = {}) => {
      assertReachable();
      return tableOf(model).filter((row) => matchesPrismaWhere(row, where))
        .length;
    },
    create: refuseWrite,
    update: refuseWrite,
    updateMany: refuseWrite,
    upsert: refuseWrite,
    delete: refuseWrite,
    deleteMany: refuseWrite,
  };
}

export const fakePrisma = {
  member: prismaModel("member"),
  organization: prismaModel("organization"),
  invitation: prismaModel("invitation"),
};

export const INVITE = "/organization/invite-member";
export const UPDATE_ROLE = "/organization/update-member-role";

export function guardHooksOf(kind: "before" | "after"): Hook[] {
  const hooks = orgRoleGuardPlugin.hooks as unknown as Partial<
    Record<"before" | "after", Hook[]>
  >;
  return hooks[kind] ?? [];
}

export function matchingGuardHooks(
  kind: "before" | "after",
  path: string | undefined,
): Hook[] {
  return guardHooksOf(kind).filter((hook) => hook.matcher({ path }));
}

export async function runGuard(
  path: string,
  body: unknown,
  session: GuardSession | null,
): Promise<void> {
  for (const hook of matchingGuardHooks("before", path)) {
    await hook.handler({
      path,
      body,
      query: {},
      headers: new Headers(),
      request: undefined,
      context: {
        session,
        adapter: fakeAdapter,
        options: {},
        orgOptions: {},
        logger: { error: () => {}, warn: () => {}, info: () => {} },
      },
    });
  }
}

export async function guardRejection(
  path: string,
  body: unknown,
  session: GuardSession | null,
): Promise<unknown> {
  try {
    await runGuard(path, body, session);
  } catch (error) {
    return error;
  }
  return undefined;
}

export function sessionOf(
  userId: string,
  activeOrganizationId: string | null,
  userRole = "user",
): GuardSession {
  return {
    user: { id: userId, role: userRole },
    session: { id: `session-${userId}`, userId, activeOrganizationId },
  };
}
