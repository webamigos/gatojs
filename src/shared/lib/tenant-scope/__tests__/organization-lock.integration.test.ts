import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/shared/lib/prisma";
import {
  lockForOrganization,
  runInOrganizationScope,
} from "@/shared/lib/tenant-scope";

const ORG_A = "0190a000-0000-7000-8000-00000000a001";
const ORG_B = "0190a000-0000-7000-8000-00000000b001";
const NAME = "webhooks.send";
const WAIT = { timeout: 4_000, interval: 20 };

interface Holder {
  hasLock(): boolean;
  release(): void;
  fail(error: Error): void;
  ended: Promise<void>;
}

const holders: Holder[] = [];

function inJob<T>(organizationId: string, work: () => Promise<T>): Promise<T> {
  return runInOrganizationScope(organizationId, work);
}

function hold(
  organizationId: string,
  name: string,
  run: typeof inJob = inJob,
): Holder {
  let locked = false;
  let release = (): void => undefined;
  let fail: (error: Error) => void = () => undefined;
  const gate = new Promise<void>((resolve, reject) => {
    release = resolve;
    fail = reject;
  });
  gate.catch(() => undefined);
  const ended = run(organizationId, () =>
    prisma.$transaction(
      async (tx) => {
        await lockForOrganization(tx, organizationId, name);
        locked = true;
        await gate;
      },
      { timeout: 15_000 },
    ),
  );
  ended.catch(() => undefined);
  const holder = { hasLock: () => locked, release, fail, ended };
  holders.push(holder);
  return holder;
}

async function advisoryLocks(granted: boolean): Promise<number> {
  const rows = await prisma.$queryRaw<{ locks: bigint }[]>`
    SELECT count(*) AS locks FROM pg_locks
    WHERE locktype = 'advisory' AND granted = ${granted}
      AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`;
  return Number(rows[0]?.locks);
}

async function untilLocked(holder: Holder): Promise<void> {
  await Promise.race([
    vi.waitFor(() => expect(holder.hasLock()).toBe(true), WAIT),
    holder.ended,
  ]);
  expect(holder.hasLock()).toBe(true);
}

async function untilOneWaits(): Promise<void> {
  await vi.waitFor(
    async () => expect(await advisoryLocks(false)).toBe(1),
    WAIT,
  );
}

describe("lockForOrganization on Postgres", () => {
  afterEach(async () => {
    holders.forEach(({ release }) => release());
    await Promise.allSettled(holders.map(({ ended }) => ended));
    holders.length = 0;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("makes a second transaction wait until the first one commits", async () => {
    const first = hold(ORG_A, NAME);
    await untilLocked(first);
    const second = hold(ORG_A, NAME);
    await untilOneWaits();

    expect(second.hasLock()).toBe(false);

    first.release();
    await first.ended;
    await untilLocked(second);
  });

  it("makes a second transaction wait until the first one rolls back", async () => {
    const first = hold(ORG_A, NAME);
    await untilLocked(first);
    const second = hold(ORG_A, NAME);
    await untilOneWaits();

    expect(second.hasLock()).toBe(false);

    first.fail(new Error("rolled back"));
    await expect(first.ended).rejects.toThrow("rolled back");
    await untilLocked(second);
  });

  it("is one lock inside and outside a job", async () => {
    const outside = hold(ORG_A, NAME, (_organizationId, work) => work());
    await untilLocked(outside);
    const inside = hold(ORG_A, NAME);
    await untilOneWaits();

    expect(inside.hasLock()).toBe(false);

    outside.release();
    await untilLocked(inside);
  });

  it.each([
    ["another name", ORG_A, "webhooks.other"],
    ["another organization", ORG_B, NAME],
  ])("does not wait for %s", async (_label, organizationId, name) => {
    const first = hold(ORG_A, NAME);
    await untilLocked(first);

    await untilLocked(hold(organizationId, name));

    expect(await advisoryLocks(true)).toBe(2);
    expect(await advisoryLocks(false)).toBe(0);
  });

  it("leaves the guard of the job closed in the same transaction", async () => {
    await inJob(ORG_A, () =>
      prisma.$transaction(async (tx) => {
        await lockForOrganization(tx, ORG_A, NAME);

        await expect(
          (async () => await tx.$queryRaw`SELECT 1`)(),
        ).rejects.toThrow("$queryRaw is not allowed in an organization job");
        await expect(
          (async () =>
            await tx.organizationModuleSetup.findMany({
              where: { organizationId: ORG_B },
            }))(),
        ).rejects.toThrow(
          "organizationModuleSetup.findMany outside job organization",
        );
      }),
    );
  });

  it("runs the lock itself for an object that carries other SQL", async () => {
    const lock = Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${NAME}), hashtext(${ORG_A}))`;
    const impostor = {
      strings: lock.strings,
      values: lock.values,
      sql: "SELECT ?::text, ?::text",
      text: "SELECT $1::text, $2::text",
    } as unknown as Prisma.Sql;

    const locks = await prisma.$transaction(async (tx) => {
      await inJob(ORG_A, async () => {
        await tx.$executeRaw(impostor);
      });
      return advisoryLocks(true);
    });

    expect(locks).toBe(1);
  });

  it("locks nothing for another organization inside a job", async () => {
    let settle = (): void => undefined;
    const checked = new Promise<void>((resolve) => {
      settle = resolve;
    });
    let refusal: unknown;
    const job = inJob(ORG_A, () =>
      prisma.$transaction(
        async (tx) => {
          try {
            await lockForOrganization(tx, ORG_B, NAME);
          } catch (error) {
            refusal = error;
          }
          await checked;
        },
        { timeout: 15_000 },
      ),
    );

    try {
      await vi.waitFor(() => expect(refusal).toBeInstanceOf(Error), WAIT);
      expect((refusal as Error).message).toBe(
        "lockForOrganization cannot lock another organization inside an organization job",
      );
      expect(await advisoryLocks(true)).toBe(0);
    } finally {
      settle();
      await job;
    }
  });
});
