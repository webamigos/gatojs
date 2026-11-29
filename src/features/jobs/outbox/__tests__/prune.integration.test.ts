import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import type { SystemJobContext } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { jobs } from "../../jobs";
import { pruneDispatchedOutbox } from "../prune";

const NOW = new Date("2026-11-28T04:15:00.000Z");

let orgA: { id: string };
let orgB: { id: string };

function envelope(organizationId: string | null): Prisma.InputJsonObject {
  return {
    v: 1,
    organizationId,
    actorUserId: null,
    serviceMode: false,
    cause: null,
    trace: null,
    failedReportedAt: null,
    payload: {},
  };
}

async function createRow(input: {
  organizationId?: string | null;
  createdAt: Date;
  dispatchedAt: Date | null;
}): Promise<string> {
  const organizationId =
    input.organizationId === undefined ? orgA.id : input.organizationId;
  const row = await withoutTenantScope("test: outbox fixture", () =>
    prisma.jobOutbox.create({
      data: {
        organizationId,
        job: "jobs-test.render",
        envelope: envelope(organizationId),
        createdAt: input.createdAt,
        availableAt: input.createdAt,
        dispatchedAt: input.dispatchedAt,
      },
      select: { id: true },
    }),
  );
  return row.id;
}

async function remainingIds(): Promise<string[]> {
  const rows = await withoutTenantScope("test: read every outbox row", () =>
    prisma.jobOutbox.findMany({ select: { id: true } }),
  );
  return rows.map(({ id }) => id).sort();
}

beforeEach(async () => {
  await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
  await resetDatabase();
  const alice = await createUser({ email: "alice@a.example" });
  const bob = await createUser({ email: "bob@b.example" });
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: alice.id, role: "owner" }],
  });
  orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: bob.id, role: "owner" }],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
  await prisma.$disconnect();
});

describe("pruneDispatchedOutbox on a real database", () => {
  it("deletes only rows dispatched more than 7 days before now", async () => {
    await createRow({
      createdAt: new Date("2026-11-19T00:00:00.000Z"),
      dispatchedAt: new Date("2026-11-20T00:00:00.000Z"),
    });
    const recent = await createRow({
      createdAt: new Date("2026-11-21T00:00:00.000Z"),
      dispatchedAt: new Date("2026-11-22T00:00:00.000Z"),
    });
    const boundary = await createRow({
      createdAt: new Date("2026-11-21T00:00:00.000Z"),
      dispatchedAt: new Date("2026-11-21T04:15:00.000Z"),
    });
    const pending = await createRow({
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      dispatchedAt: null,
    });

    const result = await pruneDispatchedOutbox({ now: NOW });

    expect(result).toEqual({ deleted: 1 });
    expect(await remainingIds()).toEqual([recent, boundary, pending].sort());
  });

  it("deletes a row dispatched 1 ms before the cutoff", async () => {
    await createRow({
      createdAt: new Date("2026-11-20T00:00:00.000Z"),
      dispatchedAt: new Date("2026-11-21T04:14:59.999Z"),
    });

    expect(await pruneDispatchedOutbox({ now: NOW })).toEqual({ deleted: 1 });
    expect(await remainingIds()).toEqual([]);
  });

  it("never deletes pending rows, however old", async () => {
    const pending = [
      await createRow({
        createdAt: new Date("2020-01-01T00:00:00.000Z"),
        dispatchedAt: null,
      }),
      await createRow({
        organizationId: null,
        createdAt: new Date("2021-01-01T00:00:00.000Z"),
        dispatchedAt: null,
      }),
    ];

    expect(await pruneDispatchedOutbox({ now: NOW })).toEqual({ deleted: 0 });
    expect(await remainingIds()).toEqual([...pending].sort());
  });

  it("deletes old rows of every organization and system rows", async () => {
    const old = new Date("2026-11-01T00:00:00.000Z");
    await createRow({ createdAt: old, dispatchedAt: old });
    await createRow({
      organizationId: orgB.id,
      createdAt: old,
      dispatchedAt: old,
    });
    await createRow({
      organizationId: null,
      createdAt: old,
      dispatchedAt: old,
    });

    expect(await pruneDispatchedOutbox({ now: NOW })).toEqual({ deleted: 3 });
    expect(await remainingIds()).toEqual([]);
  });

  it("deletes in batches until every old row is gone", async () => {
    const old = new Date("2026-11-01T00:00:00.000Z");
    for (let index = 0; index < 5; index += 1) {
      await createRow({ createdAt: old, dispatchedAt: old });
    }
    const kept = await createRow({
      createdAt: old,
      dispatchedAt: new Date("2026-11-27T00:00:00.000Z"),
    });

    expect(await pruneDispatchedOutbox({ now: NOW, batchSize: 2 })).toEqual({
      deleted: 5,
    });
    expect(await remainingIds()).toEqual([kept]);
  });

  it("deletes an exact multiple of the batch size", async () => {
    const old = new Date("2026-11-01T00:00:00.000Z");
    for (let index = 0; index < 4; index += 1) {
      await createRow({ createdAt: old, dispatchedAt: old });
    }

    expect(await pruneDispatchedOutbox({ now: NOW, batchSize: 2 })).toEqual({
      deleted: 4,
    });
    expect(await remainingIds()).toEqual([]);
  });

  it("runs outside any tenant-scope bypass", async () => {
    const old = new Date("2026-11-01T00:00:00.000Z");
    await createRow({ createdAt: old, dispatchedAt: old });

    await expect(pruneDispatchedOutbox({ now: NOW })).resolves.toEqual({
      deleted: 1,
    });
  });
});

describe("the jobs.outbox-prune job", () => {
  it("prunes with the current time", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    await createRow({
      createdAt: new Date("2026-11-19T00:00:00.000Z"),
      dispatchedAt: new Date("2026-11-20T00:00:00.000Z"),
    });
    const kept = await createRow({
      createdAt: new Date("2026-11-21T00:00:00.000Z"),
      dispatchedAt: new Date("2026-11-22T00:00:00.000Z"),
    });

    await jobs["jobs.outbox-prune"].run({}, {} as unknown as SystemJobContext);

    expect(await remainingIds()).toEqual([kept]);
  });
});
