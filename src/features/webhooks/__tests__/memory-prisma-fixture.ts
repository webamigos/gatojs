import { isDeepStrictEqual } from "node:util";
import { Prisma } from "@/generated/prisma/client";
import { newId } from "@/shared/lib/ids";
import { guardRawQuery } from "@/shared/lib/tenant-scope/tenant-scope-extension";

type Row = Record<string, unknown>;
type Args = Record<string, unknown>;

interface Relation {
  model: string;
  many: boolean;
  local: string;
  foreign: string;
}

interface Model {
  fields: readonly string[];
  defaults: () => Row;
  unique: readonly (readonly string[])[];
  relations: Record<string, Relation>;
}

const one = (model: string, local: string): Relation => ({
  model,
  many: false,
  local,
  foreign: "id",
});
const many = (model: string, foreign: string): Relation => ({
  model,
  many: true,
  local: "id",
  foreign,
});
const stamped = () => ({
  id: newId(),
  createdAt: new Date(),
  updatedAt: new Date(),
});
const organization = one("organization", "organizationId");

const MODELS: Record<string, Model> = {
  organization: {
    fields: Object.keys(Prisma.OrganizationScalarFieldEnum),
    defaults: stamped,
    unique: [["id"], ["slug"]],
    relations: {
      members: many("member", "organizationId"),
      webhookEndpoints: many("webhookEndpoint", "organizationId"),
      webhookEvents: many("webhookEvent", "organizationId"),
      webhookDeliveries: many("webhookDelivery", "organizationId"),
      webhookAttempts: many("webhookAttempt", "organizationId"),
    },
  },
  user: {
    fields: Object.keys(Prisma.UserScalarFieldEnum),
    defaults: stamped,
    unique: [["id"], ["email"]],
    relations: { members: many("member", "userId") },
  },
  member: {
    fields: Object.keys(Prisma.MemberScalarFieldEnum),
    defaults: stamped,
    unique: [["id"]],
    relations: { organization, user: one("user", "userId") },
  },
  session: {
    fields: Object.keys(Prisma.SessionScalarFieldEnum),
    defaults: stamped,
    unique: [["id"], ["token"]],
    relations: { user: one("user", "userId") },
  },
  organizationDataKey: {
    fields: Object.keys(Prisma.OrganizationDataKeyScalarFieldEnum),
    defaults: stamped,
    unique: [["organizationId"]],
    relations: { organization },
  },
  webhookEndpoint: {
    fields: Object.keys(Prisma.WebhookEndpointScalarFieldEnum),
    defaults: () => ({ ...stamped(), enabled: true, consecutiveFailures: 0 }),
    unique: [["id"]],
    relations: {
      organization,
      createdBy: one("user", "createdById"),
      deliveries: many("webhookDelivery", "endpointId"),
    },
  },
  webhookEvent: {
    fields: Object.keys(Prisma.WebhookEventScalarFieldEnum),
    defaults: stamped,
    unique: [["id"]],
    relations: {
      organization,
      deliveries: many("webhookDelivery", "eventId"),
    },
  },
  webhookDelivery: {
    fields: Object.keys(Prisma.WebhookDeliveryScalarFieldEnum),
    defaults: () => ({
      ...stamped(),
      sequence: 0,
      status: "pending",
      attempts: 0,
    }),
    unique: [["id"], ["endpointId", "eventId", "sequence"]],
    relations: {
      organization,
      createdBy: one("user", "createdById"),
      endpoint: one("webhookEndpoint", "endpointId"),
      event: one("webhookEvent", "eventId"),
      attemptLog: many("webhookAttempt", "deliveryId"),
    },
  },
  webhookAttempt: {
    fields: Object.keys(Prisma.WebhookAttemptScalarFieldEnum),
    defaults: stamped,
    unique: [["id"]],
    relations: {
      organization,
      delivery: one("webhookDelivery", "deliveryId"),
    },
  },
};

const CASCADES: Record<string, readonly (readonly [string, string])[]> = {
  webhookEndpoint: [["webhookDelivery", "endpointId"]],
  webhookEvent: [["webhookDelivery", "eventId"]],
  webhookDelivery: [["webhookAttempt", "deliveryId"]],
};

const tables = new Map<string, Row[]>();
const locks = new Map<string, Promise<void>>();
const claimants = new Map<string, number>();

let mostDeliveriesRead = 0;

const DEFAULT_TRANSACTION_TIMEOUT_MS = 5_000;

interface Transaction {
  open: boolean;
  deadline: number;
  undo: (() => void)[];
  release: (() => void)[];
  held: Set<string>;
}

function rowsOf(model: string): Row[] {
  const rows = tables.get(model) ?? [];
  tables.set(model, rows);
  return rows;
}

function modelOf(name: string): Model {
  const model = MODELS[name];
  if (model === undefined) {
    throw new Error(`memory prisma has no model ${name}`);
  }
  return model;
}

function isPlain(value: unknown): value is Row {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof Date)
  );
}

function comparable(value: unknown): number | string | null {
  if (value instanceof Date) {
    return value.getTime();
  }
  return typeof value === "number" || typeof value === "string" ? value : null;
}

function isOrdered(
  left: unknown,
  right: unknown,
  accept: (difference: number) => boolean,
): boolean {
  const a = comparable(left);
  const b = comparable(right);
  if (a === null || b === null) {
    return false;
  }
  if (a === b) {
    return accept(0);
  }
  return accept(a < b ? -1 : 1);
}

const listHas = (value: unknown, item: unknown) =>
  Array.isArray(value) && value.includes(item);

const OPERATORS: Record<string, (value: unknown, operand: unknown) => boolean> =
  {
    equals: isDeepStrictEqual,
    not: (value, operand) => !matchesScalar(value, operand),
    in: (value, operand) =>
      (operand as unknown[]).some((entry) => isDeepStrictEqual(value, entry)),
    notIn: (value, operand) =>
      value !== null &&
      !(operand as unknown[]).some((entry) => isDeepStrictEqual(value, entry)),
    lt: (value, operand) => isOrdered(value, operand, (sign) => sign < 0),
    lte: (value, operand) => isOrdered(value, operand, (sign) => sign <= 0),
    gt: (value, operand) => isOrdered(value, operand, (sign) => sign > 0),
    gte: (value, operand) => isOrdered(value, operand, (sign) => sign >= 0),
    has: listHas,
    hasSome: (value, operand) =>
      (operand as unknown[]).some((entry) => listHas(value, entry)),
    hasEvery: (value, operand) =>
      (operand as unknown[]).every((entry) => listHas(value, entry)),
  };

function matchesScalar(value: unknown, condition: unknown): boolean {
  if (!isPlain(condition)) {
    return isDeepStrictEqual(value, condition);
  }
  return Object.entries(condition).every(([operator, operand]) => {
    const compare = OPERATORS[operator];
    if (compare === undefined) {
      throw new Error(`memory prisma has no filter operator ${operator}`);
    }
    return operand === undefined || compare(value, operand);
  });
}

function relatedRows(row: Row, relation: Relation): Row[] {
  const key = row[relation.local];
  return key === null
    ? []
    : rowsOf(relation.model).filter((other) => other[relation.foreign] === key);
}

function matchesRelation(
  row: Row,
  relation: Relation,
  condition: unknown,
): boolean {
  const related = relatedRows(row, relation);
  const matching = (where: unknown) =>
    related.filter((other) => matches(relation.model, other, where));
  if (!relation.many) {
    if (condition === null) {
      return related.length === 0;
    }
    const filter = condition as Row;
    if ("isNot" in filter) {
      return matching(filter.isNot).length === 0;
    }
    return matching("is" in filter ? filter.is : filter).length > 0;
  }
  const { some, none, every } = condition as Row;
  return (
    (some === undefined || matching(some).length > 0) &&
    (none === undefined || matching(none).length === 0) &&
    (every === undefined || matching(every).length === related.length)
  );
}

function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [value];
}

function matches(modelName: string, row: Row, where: unknown): boolean {
  if (!isPlain(where)) {
    return true;
  }
  const model = modelOf(modelName);
  return Object.entries(where).every(([key, condition]) => {
    if (condition === undefined) {
      return true;
    }
    if (key === "AND") {
      return asList(condition).every((part) => matches(modelName, row, part));
    }
    if (key === "OR") {
      return asList(condition).some((part) => matches(modelName, row, part));
    }
    if (key === "NOT") {
      return !asList(condition).some((part) => matches(modelName, row, part));
    }
    const relation = model.relations[key];
    if (relation !== undefined) {
      return matchesRelation(row, relation, condition);
    }
    const isCompoundKey = model.unique.some(
      (fields) => fields.length > 1 && fields.join("_") === key,
    );
    if (isCompoundKey) {
      return matches(modelName, row, condition);
    }
    if (!model.fields.includes(key)) {
      throw new Error(`memory prisma: ${modelName} has no field ${key}`);
    }
    return matchesScalar(row[key], condition);
  });
}

function stored(value: unknown): unknown {
  return value === Prisma.DbNull || value === Prisma.JsonNull ? null : value;
}

function written(model: Model, name: string, row: Row, data: unknown): Row {
  const changes: Row = {};
  for (const [key, value] of Object.entries((data ?? {}) as Row)) {
    const relation = model.relations[key];
    if (value === undefined) {
      continue;
    }
    if (relation !== undefined && !relation.many) {
      changes[relation.local] = ((value as Row).connect as Row).id;
      continue;
    }
    if (!model.fields.includes(key)) {
      throw new Error(`memory prisma: ${name} has no writable field ${key}`);
    }
    if (isPlain(value) && "increment" in value) {
      changes[key] = Number(row[key]) + Number(value.increment);
    } else if (isPlain(value) && "decrement" in value) {
      changes[key] = Number(row[key]) - Number(value.decrement);
    } else if (isPlain(value) && "set" in value) {
      changes[key] = value.set;
    } else {
      changes[key] = stored(value);
    }
  }
  return changes;
}

function knownError(message: string, code: string) {
  return new Prisma.PrismaClientKnownRequestError(message, {
    code,
    clientVersion: "memory",
  });
}

function assertUnique(name: string, candidate: Row): void {
  for (const fields of modelOf(name).unique) {
    const isTaken = rowsOf(name).some(
      (row) =>
        row !== candidate &&
        fields.every(
          (field) => row[field] !== null && row[field] === candidate[field],
        ),
    );
    if (isTaken) {
      throw knownError(`Unique constraint failed on ${fields.join()}`, "P2002");
    }
  }
}

function projected(name: string, row: Row, args: Args): Row {
  const model = modelOf(name);
  const { select, include } = args as { select?: Row; include?: Row };
  const scalars = select === undefined ? model.fields : [];
  const result: Row = Object.fromEntries(
    scalars.map((field) => [field, row[field]]),
  );
  for (const [key, wanted] of Object.entries(select ?? include ?? {})) {
    if (!wanted) {
      continue;
    }
    if (key === "_count") {
      const counted = Object.entries((wanted as { select: Row }).select);
      result[key] = Object.fromEntries(
        counted.map(([relationName, filter]) => {
          const relation = model.relations[relationName]!;
          const where = isPlain(filter) ? filter.where : undefined;
          return [
            relationName,
            relatedRows(row, relation).filter((other) =>
              matches(relation.model, other, where),
            ).length,
          ];
        }),
      );
      continue;
    }
    const relation = model.relations[key];
    if (relation === undefined) {
      if (!model.fields.includes(key)) {
        throw new Error(`memory prisma: ${name} has no field ${key}`);
      }
      result[key] = row[key];
      continue;
    }
    const nested = isPlain(wanted) ? wanted : {};
    const related = selected(
      relation.model,
      relatedRows(row, relation),
      nested,
    ).map((other) => projected(relation.model, other, nested));
    result[key] = relation.many ? related : (related[0] ?? null);
  }
  return structuredClone(result);
}

function comparedBy(orderBy: unknown): (left: Row, right: Row) => number {
  const orders = asList(orderBy ?? []).flatMap((order) =>
    Object.entries(order as Row),
  );
  return (left, right) => {
    for (const [field, direction] of orders) {
      const sort = isPlain(direction) ? direction.sort : direction;
      if (!isDeepStrictEqual(left[field], right[field])) {
        const isBefore = isOrdered(
          left[field],
          right[field],
          (sign) => sign < 0,
        );
        return isBefore === (sort === "asc") ? -1 : 1;
      }
    }
    return 0;
  };
}

// WHY: Prisma looks the cursor up by its key alone, so a cursor outside the filter still
// moves the start of the page; a fixture that ignored it would hide a missing check.
function fromCursor(
  name: string,
  rows: Row[],
  cursor: Row | undefined,
  compare: (left: Row, right: Row) => number,
): Row[] {
  if (cursor === undefined) {
    return rows;
  }
  const anchor = rowsOf(name).find((row) => matches(name, row, cursor));
  return anchor === undefined
    ? []
    : rows.filter((row) => compare(row, anchor) >= 0);
}

function selected(name: string, rows: Row[], args: Args): Row[] {
  const {
    cursor,
    skip = 0,
    take,
  } = args as { skip?: number; take?: number } & {
    cursor?: Row;
  };
  const compare = comparedBy(args.orderBy);
  const found = rows
    .filter((row) => matches(name, row, args.where))
    .sort(compare);
  return fromCursor(name, found, cursor, compare).slice(
    skip,
    take === undefined ? undefined : skip + take,
  );
}

function openTransaction(timeout: number): Transaction {
  return {
    open: true,
    deadline: Date.now() + timeout,
    undo: [],
    release: [],
    held: new Set(),
  };
}

function insert(name: string, data: unknown, tx?: Transaction): Row {
  const model = modelOf(name);
  const empty = Object.fromEntries(model.fields.map((field) => [field, null]));
  const nested = Object.entries((data ?? {}) as Row).filter(
    ([key]) => model.relations[key]?.many,
  );
  const plain = Object.fromEntries(
    Object.entries((data ?? {}) as Row).filter(
      ([key]) => !model.relations[key]?.many,
    ),
  );
  const row: Row = {
    ...empty,
    ...Object.fromEntries(
      Object.entries(model.defaults()).filter(([key]) =>
        model.fields.includes(key),
      ),
    ),
    ...structuredClone(written(model, name, empty, plain)),
  };
  assertUnique(name, row);
  rowsOf(name).push(row);
  tx?.undo.push(() => {
    rowsOf(name).splice(rowsOf(name).indexOf(row), 1);
  });
  for (const [key, value] of nested) {
    const relation = model.relations[key]!;
    for (const child of asList((value as Row).create)) {
      insert(
        relation.model,
        { ...(child as Row), [relation.foreign]: row.id },
        tx,
      );
    }
  }
  return row;
}

function change(name: string, row: Row, data: unknown, tx?: Transaction): Row {
  const model = modelOf(name);
  const before = { ...row };
  const touched = model.fields.includes("updatedAt")
    ? { updatedAt: new Date() }
    : {};
  Object.assign(row, touched, structuredClone(written(model, name, row, data)));
  try {
    assertUnique(name, row);
  } catch (error) {
    Object.assign(row, before);
    throw error;
  }
  tx?.undo.push(() => {
    Object.assign(row, before);
  });
  return row;
}

function remove(name: string, row: Row, tx?: Transaction): void {
  const rows = rowsOf(name);
  if (!rows.includes(row)) {
    return;
  }
  rows.splice(rows.indexOf(row), 1);
  tx?.undo.push(() => {
    rows.push(row);
  });
  for (const [child, foreign] of CASCADES[name] ?? []) {
    for (const orphan of rowsOf(child).filter(
      (other) => other[foreign] === row.id,
    )) {
      remove(child, orphan, tx);
    }
  }
}

function createdMany(name: string, args: Args, tx?: Transaction): Row[] {
  const created: Row[] = [];
  for (const data of asList(args.data)) {
    try {
      created.push(insert(name, data, tx));
    } catch (error) {
      const isDuplicate =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002";
      if (!isDuplicate || args.skipDuplicates !== true) {
        throw error;
      }
    }
  }
  return created;
}

function requiredRow(name: string, args: Args): Row {
  const [row] = selected(name, rowsOf(name), { where: args.where });
  if (row === undefined) {
    throw knownError(`No ${name} found`, "P2025");
  }
  return row;
}

function aggregated(rows: Row[], args: Args): Row {
  const over = (
    fields: unknown,
    pick: (values: (number | string | Date)[]) => unknown,
  ) =>
    Object.fromEntries(
      Object.keys((fields ?? {}) as Row).map((field) => {
        const values = rows
          .map((row) => row[field])
          .filter((value) => value !== null) as (number | string | Date)[];
        return [field, values.length === 0 ? null : pick(values)];
      }),
    );
  const extreme = (sign: -1 | 1) => (values: (number | string | Date)[]) =>
    values.reduce((best, value) =>
      isOrdered(value, best, (difference) => difference === sign)
        ? value
        : best,
    );
  return {
    _max: over(args._max, extreme(1)),
    _min: over(args._min, extreme(-1)),
    _count: args._count === true ? rows.length : { _all: rows.length },
  };
}

type Operation = (name: string, args: Args, tx?: Transaction) => unknown;

const first: Operation = (name, args) => {
  const [row] = selected(name, rowsOf(name), { ...args, take: 1 });
  return row === undefined ? null : projected(name, row, args);
};

const firstOrThrow: Operation = (name, args) =>
  projected(name, requiredRow(name, args), args);

const OPERATIONS: Record<string, Operation> = {
  findUnique: first,
  findFirst: first,
  findUniqueOrThrow: firstOrThrow,
  findFirstOrThrow: firstOrThrow,
  findMany: (name, args) =>
    selected(name, rowsOf(name), args).map((row) => projected(name, row, args)),
  count: (name, args) => selected(name, rowsOf(name), args).length,
  aggregate: (name, args) =>
    aggregated(selected(name, rowsOf(name), args), args),
  create: (name, args, tx) =>
    projected(name, insert(name, args.data, tx), args),
  createMany: (name, args, tx) => ({
    count: createdMany(name, args, tx).length,
  }),
  createManyAndReturn: (name, args, tx) =>
    createdMany(name, args, tx).map((row) => projected(name, row, args)),
  update: (name, args, tx) =>
    projected(name, change(name, requiredRow(name, args), args.data, tx), args),
  updateMany: (name, args, tx) => {
    const rows = selected(name, rowsOf(name), { where: args.where });
    rows.forEach((row) => change(name, row, args.data, tx));
    return { count: rows.length };
  },
  updateManyAndReturn: (name, args, tx) =>
    selected(name, rowsOf(name), { where: args.where }).map((row) =>
      projected(name, change(name, row, args.data, tx), args),
    ),
  upsert: (name, args, tx) => {
    const [row] = selected(name, rowsOf(name), { where: args.where });
    return projected(
      name,
      row === undefined
        ? insert(name, args.create, tx)
        : change(name, row, args.update, tx),
      args,
    );
  },
  delete: (name, args, tx) => {
    const row = requiredRow(name, args);
    remove(name, row, tx);
    return projected(name, row, args);
  },
  deleteMany: (name, args, tx) => {
    const rows = selected(name, rowsOf(name), { where: args.where });
    rows.forEach((row) => remove(name, row, tx));
    return { count: rows.length };
  },
};

function tick(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function assertOpen(tx?: Transaction): void {
  if (tx !== undefined && !tx.open) {
    throw new Error("memory prisma: the transaction is already closed");
  }
  if (tx !== undefined && Date.now() > tx.deadline) {
    throw knownError("Transaction already closed: it timed out", "P2028");
  }
}

async function lock(key: string, tx?: Transaction): Promise<void> {
  if (tx === undefined || tx.held.has(key)) {
    return;
  }
  tx.held.add(key);
  const previous = locks.get(key) ?? Promise.resolve();
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  locks.set(
    key,
    previous.then(() => held),
  );
  claimants.set(key, (claimants.get(key) ?? 0) + 1);
  tx.release.push(() => {
    claimants.set(key, (claimants.get(key) ?? 1) - 1);
    release();
  });
  await previous;
}

function rawText(query: unknown): string {
  if (typeof query === "string") {
    return query;
  }
  const { strings } = query as { strings?: readonly string[] };
  return (strings ?? (query as readonly string[])).join("?");
}

function rawValues(query: unknown, values: unknown[]): unknown[] {
  const inner = (query as { values?: unknown[] }).values;
  return values.length > 0 ? values : (inner ?? []);
}

function rawQuery(operation: string, tx?: Transaction) {
  return (query: unknown, ...values: unknown[]) =>
    guardRawQuery(operation, query, async () => {
      await tick();
      assertOpen(tx);
      const text = rawText(query);
      if (!text.includes("pg_advisory_xact_lock")) {
        throw new Error(`memory prisma has no raw query ${text}`);
      }
      await lock(JSON.stringify([text, rawValues(query, values)]), tx);
      return [];
    });
}

function noteDeliveriesRead(operation: string, result: unknown): void {
  if (operation === "count") {
    mostDeliveriesRead = Math.max(mostDeliveriesRead, Number(result));
  }
  if (operation === "findMany") {
    mostDeliveriesRead = Math.max(
      mostDeliveriesRead,
      (result as unknown[]).length,
    );
  }
}

function delegate(name: string, tx?: Transaction) {
  return Object.fromEntries(
    Object.entries(OPERATIONS).map(([operation, run]) => [
      operation,
      async (args: Args = {}) => {
        await tick();
        assertOpen(tx);
        const result = await run(name, args, tx);
        if (name === "webhookDelivery") {
          noteDeliveriesRead(operation, result);
        }
        return result;
      },
    ]),
  );
}

function clientFor(tx?: Transaction): Record<string, unknown> {
  return {
    ...Object.fromEntries(
      Object.keys(MODELS).map((name) => [name, delegate(name, tx)]),
    ),
    $executeRaw: rawQuery("$executeRaw", tx),
    $queryRaw: rawQuery("$queryRaw", tx),
    $executeRawUnsafe: rawQuery("$executeRawUnsafe", tx),
    $queryRawUnsafe: rawQuery("$queryRawUnsafe", tx),
  };
}

async function transaction(
  work: ((client: unknown) => Promise<unknown>) | Promise<unknown>[],
  { timeout = DEFAULT_TRANSACTION_TIMEOUT_MS }: { timeout?: number } = {},
): Promise<unknown> {
  if (Array.isArray(work)) {
    return Promise.all(work);
  }
  const tx = openTransaction(timeout);
  try {
    const result = await work(clientFor(tx));
    assertOpen(tx);
    return result;
  } catch (error) {
    tx.undo.reverse().forEach((undo) => undo());
    throw error;
  } finally {
    tx.open = false;
    tx.release.forEach((release) => release());
  }
}

function resetMemoryPrisma(): void {
  tables.clear();
  locks.clear();
  claimants.clear();
  mostDeliveriesRead = 0;
}

export const memoryHarness = {
  store: "memory",
  reset: async () => resetMemoryPrisma(),
  isBlocked: async () => [...claimants.values()].some((count) => count > 1),
  mostDeliveriesRead: () => mostDeliveriesRead,
};

export const memoryPrisma = {
  ...clientFor(),
  $transaction: transaction,
  $disconnect: async () => undefined,
};
