import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { AuditEvent } from "@/shared/lib/audit";

export const ORG_A = "01a27925-0900-7000-8000-00000000000a";
export const ORG_B = "01a27925-0900-7000-8000-00000000000b";
export const ANNA = "01a27925-0900-7000-8000-0000000000a1";
export const BASIA = "01a27925-0900-7000-8000-0000000000a2";
export const CELINA = "01a27925-0900-7000-8000-0000000000b1";

export const annaInA: OrgContext = {
  userId: ANNA,
  organizationId: ORG_A,
  orgRole: "owner",
  memberRole: "owner",
  userRole: "user",
  serviceMode: false,
  impersonatedBy: null,
  timezone: "Europe/Warsaw",
};

export interface ContractRow {
  id: string;
  organizationId: string;
  status: string;
  archivedAt: string | null;
  archivedById: string | null;
  archiveReason?: string | null;
}

type Entries = Record<string, unknown>;
interface Query {
  where: Entries;
  data?: Entries;
  select?: Entries;
}

export const store = {
  rows: [] as ContractRow[],
  queries: [] as Query[],
  steps: [] as string[],
  audits: [] as AuditEvent[],
  isOpen: false,
  commitFails: false,
  auditFails: false,
  committed: [] as ContractRow[],
  changedByOthers: undefined as Partial<ContractRow> | undefined,
};

export function resetStore(rows: ContractRow[]): void {
  store.rows = structuredClone(rows);
  store.queries = [];
  store.steps = [];
  store.audits = [];
  store.isOpen = false;
  store.commitFails = false;
  store.auditFails = false;
  store.committed = [];
  store.changedByOthers = undefined;
}

export function storedRow(id: string): ContractRow | undefined {
  return store.rows.find((row) => row.id === id);
}

function stored(value: unknown): unknown {
  return value instanceof Date
    ? value.toISOString().replace("Z", "000Z")
    : value;
}

function loaded(value: unknown, field: string): unknown {
  return field === "archivedAt" && typeof value === "string"
    ? new Date(`${value.slice(0, 23)}Z`)
    : value;
}

const OPERATORS: Record<string, (cell: unknown, operand: unknown) => boolean> =
  {
    equals: (cell, operand) => cell === operand,
    not: (cell, operand) => cell !== operand,
    gte: (cell, operand) => cell !== null && String(cell) >= String(operand),
    gt: (cell, operand) => cell !== null && String(cell) > String(operand),
    lte: (cell, operand) => cell !== null && String(cell) <= String(operand),
    lt: (cell, operand) => cell !== null && String(cell) < String(operand),
  };

function fits(cell: unknown, condition: unknown): boolean {
  if (
    condition === null ||
    condition instanceof Date ||
    typeof condition !== "object"
  ) {
    return cell === stored(condition);
  }
  return Object.entries(condition).every(([operator, operand]) => {
    const compare = OPERATORS[operator];
    if (compare === undefined) {
      throw new Error(`the fake transaction does not know ${operator}`);
    }
    return compare(cell, stored(operand));
  });
}

// WHY: like Prisma, an undefined condition is dropped, so a missing id matches every row.
function matching(where: Entries): ContractRow[] {
  const conditions = Object.entries(where).filter(
    ([, condition]) => condition !== undefined,
  );
  return store.rows.filter((row) =>
    conditions.every(([field, condition]) =>
      fits(row[field as keyof ContractRow], condition),
    ),
  );
}

function assertKnownFields(entries: Entries): void {
  for (const field of Object.keys(entries)) {
    if (!store.rows.some((row) => field in row)) {
      throw new Error(`the model has no field ${field}`);
    }
  }
}

function record(query: Query): void {
  const { where, data = {}, select = {} } = query;
  if (where.organizationId === undefined) {
    throw new Error("a query without organizationId");
  }
  if (where.archivedAt === undefined) {
    throw new Error("a query that does not say which rows it means");
  }
  [where, data, select].forEach(assertKnownFields);
  store.queries.push(query);
}

function applyChangeOfOthers({ id }: Query["where"]): void {
  for (const row of [...store.rows, ...store.committed]) {
    if (row.id === id) {
      Object.assign(row, store.changedByOthers);
    }
  }
}

function delegate(assertUsable: () => void) {
  const find = async (query: Query) => {
    assertUsable();
    record(query);
    store.steps.push("read");
    const [row] = matching(query.where);
    return row === undefined
      ? null
      : Object.fromEntries(
          Object.entries(row)
            .filter(
              ([field]) =>
                query.select === undefined || query.select[field] === true,
            )
            .map(([field, value]) => [field, loaded(value, field)]),
        );
  };
  return {
    findFirst: find,
    findUnique: find,
    updateMany: async (query: Required<Pick<Query, "where" | "data">>) => {
      assertUsable();
      record(query);
      store.steps.push("update");
      applyChangeOfOthers(query.where);
      const rows = matching(query.where);
      for (const row of rows) {
        Object.assign(
          row,
          Object.fromEntries(
            Object.entries(query.data).map(([field, value]) => [
              field,
              stored(value),
            ]),
          ),
        );
      }
      return { count: rows.length };
    },
  };
}

export const fakePrisma = {
  contract: delegate(() => undefined),
  $transaction: async (run: (tx: object) => Promise<unknown>) => {
    store.committed = structuredClone(store.rows);
    store.isOpen = true;
    const assertOpen = () => {
      if (!store.isOpen) {
        throw new Error("the transaction has ended");
      }
    };
    try {
      const result = await run({ contract: delegate(assertOpen) });
      if (store.commitFails) {
        throw new Error("the commit failed");
      }
      store.steps.push("commit");
      return result;
    } catch (error) {
      store.rows = store.committed;
      store.steps.push("rollback");
      throw error;
    } finally {
      store.isOpen = false;
    }
  },
};

export const recordingSink = async (event: AuditEvent): Promise<void> => {
  store.steps.push("audit");
  store.audits.push(event);
  if (store.auditFails) {
    throw new Error("the audit log is down");
  }
};

interface ContractReader {
  contract: { findFirst(query: Query): Promise<Entries | null> };
}

export function readThrough(tx: unknown, id: string): Promise<Entries | null> {
  return (tx as ContractReader).contract.findFirst({
    where: { id, organizationId: ORG_A, archivedAt: {} },
    select: { archivedAt: true, archivedById: true },
  });
}
