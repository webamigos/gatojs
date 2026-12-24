import {
  backendPid,
  firstPidBlockedBy,
  type Tx,
} from "@/features/users/__tests__/lock-interleave-fixture";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import {
  claimNumber,
  nextNumber,
  previewNextNumber,
  raiseSequence,
} from "../api";
import { defineNumbering, type Numbering } from "../define-numbering";

export type { Tx };

const target = {
  model: "OrganizationModuleSetup",
  field: "moduleKey",
} as const;

export const requests = defineNumbering({
  ...target,
  key: "requests.request",
  format: "REQ/{n}/{MM}/{YYYY}",
  reset: "monthly",
  manual: "format",
});

export const automaticOnly = defineNumbering({
  ...target,
  key: "requests.automatic",
  format: "AUT/{n}/{MM}/{YYYY}",
  reset: "monthly",
});

export const freeText = defineNumbering({
  ...target,
  key: "requests.free",
  format: "FREE/{n}/{MM}/{YYYY}",
  reset: "monthly",
  manual: "free",
});

export interface World {
  userId: string;
  orgA: string;
  orgB: string;
}

export async function createWorld(): Promise<World> {
  await resetDatabase();
  const { id: userId } = await createUser({ email: "anna@example.com" });
  const [orgA, orgB] = [
    await createOrganization({
      name: "Org A",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [{ userId, role: "owner" }],
    }),
    await createOrganization({
      name: "Org B",
      createdAt: new Date("2026-02-01T00:00:00.000Z"),
      members: [{ userId, role: "owner" }],
    }),
  ];
  return { userId, orgA: orgA.id, orgB: orgB.id };
}

export function contextOf(organizationId: string, timezone = "Europe/Warsaw") {
  return { organizationId, timezone };
}

export function inRequestOf<T>(
  organizationId: string,
  fn: () => Promise<T>,
): Promise<T> {
  return runInRequestOrganization({ organizationId }, fn);
}

interface NumberCalls {
  next(day?: string): ReturnType<typeof nextNumber>;
  claim(text: string): ReturnType<typeof claimNumber>;
  raise(day: string, value: number): Promise<void>;
  save(number: string): Promise<void>;
}

export function numbersIn(
  tx: Tx,
  organizationId: string,
  numbering: Numbering = requests,
): NumberCalls {
  const context = contextOf(organizationId);
  const run = <T>(fn: () => Promise<T>) => inRequestOf(organizationId, fn);
  return {
    next: (day = "2027-01-05") =>
      run(() => nextNumber(tx, context, numbering, { day })),
    claim: (text) => run(() => claimNumber(tx, context, numbering, text)),
    raise: (day, value) =>
      run(() => raiseSequence(tx, context, numbering, { day, value })),
    save: (number) =>
      run(async () => {
        await tx.organizationModuleSetup.create({
          data: {
            organizationId,
            moduleKey: number,
            moduleVersion: "1.0.0",
            finishedAt: new Date("2027-01-05T10:00:00.000Z"),
          },
        });
      }),
  };
}

export function transact<T>(
  organizationId: string,
  work: (numbers: NumberCalls) => Promise<T>,
  numbering: Numbering = requests,
): Promise<T> {
  return prisma.$transaction(
    (tx) => work(numbersIn(tx, organizationId, numbering)),
    { maxWait: 15_000, timeout: 15_000 },
  );
}

export function preview(
  organizationId: string,
  numbering: Numbering = requests,
  day = "2027-01-05",
): ReturnType<typeof previewNextNumber> {
  return inRequestOf(organizationId, () =>
    previewNextNumber(contextOf(organizationId), numbering, { day }),
  );
}

export async function seedCounter(
  organizationId: string,
  lastValue: number,
  { key }: Numbering = requests,
): Promise<void> {
  await prisma.numberSequence.create({
    data: { organizationId, key, period: "2027-01", lastValue },
  });
}

export async function countersOf(
  organizationId: string,
): Promise<{ key: string; period: string; lastValue: number }[]> {
  return prisma.numberSequence.findMany({
    where: { organizationId },
    select: { key: true, period: true, lastValue: true },
    orderBy: [{ key: "asc" }, { period: "asc" }],
  });
}

export async function savedNumbers(organizationId: string): Promise<string[]> {
  const rows = await prisma.organizationModuleSetup.findMany({
    where: { organizationId },
    select: { moduleKey: true },
  });
  return rows.map(({ moduleKey }) => moduleKey);
}

export function growingAfterFirstRead(
  tx: Tx,
  organizationId: string,
  grownTo: number,
): { tx: Tx; hasGrown: () => boolean } {
  let grown = false;
  const grow = async () => {
    grown = true;
    await inRequestOf(organizationId, async () => {
      await tx.numberSequence.updateMany({
        where: { organizationId, key: requests.key, period: "2027-01" },
        data: { lastValue: grownTo },
      });
    });
  };
  const numberSequence = new Proxy(tx.numberSequence, {
    get(delegate, name) {
      const method: unknown = Reflect.get(delegate, name);
      if (typeof method !== "function") {
        return method;
      }
      return async (...args: unknown[]) => {
        const result: unknown = await Reflect.apply(method, delegate, args);
        if (!grown && isCounterRow(result)) {
          await grow();
        }
        return result;
      };
    },
  });
  const growing = new Proxy(tx, {
    get: (client, name) =>
      name === "numberSequence" ? numberSequence : Reflect.get(client, name),
  });
  return { tx: growing, hasGrown: () => grown };
}

function isCounterRow(result: unknown): boolean {
  return typeof result === "object" && result !== null && "lastValue" in result;
}

export interface OpenTransaction<T> {
  result: T;
  untilOneWaits(): Promise<void>;
  commit(): Promise<void>;
  rollBack(): Promise<void>;
}

const open: OpenTransaction<unknown>[] = [];

export async function holdTransaction<T>(
  organizationId: string,
  work: (numbers: NumberCalls) => Promise<T>,
  numbering: Numbering = requests,
): Promise<OpenTransaction<T>> {
  const started = Promise.withResolvers<{ pid: number; result: T }>();
  const gate = Promise.withResolvers<void>();
  const ended = prisma.$transaction(
    async (tx) => {
      const pid = await backendPid(tx);
      const result = await work(numbersIn(tx, organizationId, numbering));
      started.resolve({ pid, result });
      await gate.promise;
    },
    { maxWait: 15_000, timeout: 15_000 },
  );
  ended.catch(started.reject);
  const { pid, result } = await started.promise;
  const held: OpenTransaction<T> = {
    result,
    untilOneWaits: async () => {
      await firstPidBlockedBy(pid);
    },
    commit: async () => {
      gate.resolve();
      await ended;
    },
    rollBack: async () => {
      gate.reject(new Error("rolled back by the test"));
      await Promise.allSettled([ended]);
    },
  };
  open.push(held);
  return held;
}

export async function endOpenTransactions(): Promise<void> {
  await Promise.all(open.splice(0).map((held) => held.rollBack()));
}

export function meetingPoint(size: number): () => Promise<void> {
  const everyoneIsHere = Promise.withResolvers<void>();
  let arrived = 0;
  return () => {
    arrived += 1;
    if (arrived === size) {
      everyoneIsHere.resolve();
    }
    return everyoneIsHere.promise;
  };
}
