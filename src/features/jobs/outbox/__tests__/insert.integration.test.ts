import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.JOBS_MAX_ENVELOPE_BYTES = "2048";
});

import {
  JobOptionsError,
  JobPayloadError,
  type JobEnvelope,
  type JobOutboxEntry,
} from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import {
  runInOrganizationScope,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { jobRuntime } from "../../job-runtime";
import {
  insertOutboxRow,
  isOutboxWriter,
  OUTBOX_MAX_ENVELOPE_BYTES,
} from "../insert";

interface World {
  orgA: { id: string };
  orgB: { id: string };
}

let world: World;

function envelope(
  organizationId: string | null,
  payload: Record<string, unknown> = { invoiceId: "inv-1" },
): JobEnvelope {
  return {
    v: 1,
    organizationId,
    actorUserId: organizationId === null ? null : "user-1",
    serviceMode: false,
    cause: null,
    trace: null,
    failedReportedAt: null,
    payload,
  };
}

function organizationEntry(
  organizationId: string,
  overrides: Partial<JobOutboxEntry> = {},
): JobOutboxEntry {
  return {
    job: "invoices.render-pdf",
    organizationId,
    envelope: envelope(organizationId),
    keyHash: "h1",
    coalesceKey: null,
    traceparent: null,
    delayMs: 0,
    ...overrides,
  };
}

function systemEntry(overrides: Partial<JobOutboxEntry> = {}): JobOutboxEntry {
  return {
    job: "jobs.outbox-prune",
    organizationId: null,
    envelope: envelope(null, {}),
    keyHash: null,
    coalesceKey: null,
    traceparent: null,
    delayMs: 0,
    ...overrides,
  };
}

const ENVELOPE_PADDING_KEY = "text";

function envelopeOfBytes(
  organizationId: string,
  bytes: number,
  character = "a",
): JobEnvelope {
  const empty = envelope(organizationId, { [ENVELOPE_PADDING_KEY]: "" });
  const missing = bytes - Buffer.byteLength(JSON.stringify(empty), "utf8");
  const characterBytes = Buffer.byteLength(character, "utf8");
  const padding =
    character.repeat(Math.floor(missing / characterBytes)) +
    "a".repeat(missing % characterBytes);
  const sized = envelope(organizationId, { [ENVELOPE_PADDING_KEY]: padding });
  expect(Buffer.byteLength(JSON.stringify(sized), "utf8")).toBe(bytes);
  return sized;
}

async function allRows() {
  return withoutTenantScope("test: read every outbox row", () =>
    prisma.jobOutbox.findMany({ orderBy: { createdAt: "asc" } }),
  );
}

beforeEach(async () => {
  await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
  await resetDatabase();
  const alice = await createUser({ email: "alice@a.example" });
  const bob = await createUser({ email: "bob@b.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: alice.id, role: "owner" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: bob.id, role: "owner" }],
  });
  world = { orgA, orgB };
});

afterAll(async () => {
  await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
  await prisma.$disconnect();
});

describe("insertOutboxRow on a real database", () => {
  it("writes one row with the entry's columns in a committed transaction", async () => {
    const entry = organizationEntry(world.orgA.id, {
      coalesceKey: "c-hash",
      traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01",
    });

    const result = await prisma.$transaction((tx) =>
      insertOutboxRow(entry, { tx }),
    );

    const rows = await allRows();
    expect(rows).toHaveLength(1);
    expect(result).toEqual({ outboxId: rows[0]?.id, duplicate: false });
    expect(rows[0]).toMatchObject({
      organizationId: world.orgA.id,
      job: "invoices.render-pdf",
      envelope: {
        v: 1,
        organizationId: world.orgA.id,
        actorUserId: "user-1",
        serviceMode: false,
        cause: null,
        trace: null,
        failedReportedAt: null,
        payload: { invoiceId: "inv-1" },
      },
      keyHash: "h1",
      coalesceKey: "c-hash",
      traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01",
      dispatchedAt: null,
      dispatchAttempts: 0,
      lastError: null,
    });
  });

  it("writes the row on its own when no tx is given", async () => {
    const result = await insertOutboxRow(organizationEntry(world.orgA.id));

    const rows = await allRows();
    expect(rows.map(({ id }) => id)).toEqual([result.outboxId]);
    expect(result.duplicate).toBe(false);
  });

  it("writes nothing when the caller's transaction rolls back", async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        await insertOutboxRow(organizationEntry(world.orgA.id), { tx });
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");

    expect(await allRows()).toEqual([]);
  });

  it("returns the first row for a second insert with the same keyHash in the same organization", async () => {
    const first = await insertOutboxRow(organizationEntry(world.orgA.id));

    const second = await insertOutboxRow(
      organizationEntry(world.orgA.id, {
        envelope: envelope(world.orgA.id, { invoiceId: "inv-2" }),
      }),
    );

    expect(second).toEqual({ outboxId: first.outboxId, duplicate: true });
    const rows = await allRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.envelope).toMatchObject({
      payload: { invoiceId: "inv-1" },
    });
  });

  it("keeps the caller's transaction usable after a duplicate", async () => {
    const first = await insertOutboxRow(organizationEntry(world.orgA.id));

    const results = await prisma.$transaction(async (tx) => {
      const duplicate = await insertOutboxRow(
        organizationEntry(world.orgA.id),
        { tx },
      );
      const other = await insertOutboxRow(
        organizationEntry(world.orgA.id, { keyHash: "h2" }),
        { tx },
      );
      await tx.organization.update({
        where: { id: world.orgA.id },
        data: { name: "Org A renamed" },
      });
      return { duplicate, other };
    });

    expect(results.duplicate).toEqual({
      outboxId: first.outboxId,
      duplicate: true,
    });
    expect(results.other.duplicate).toBe(false);
    expect((await allRows()).map(({ keyHash }) => keyHash).sort()).toEqual([
      "h1",
      "h2",
    ]);
    const organization = await prisma.organization.findUniqueOrThrow({
      where: { id: world.orgA.id },
      select: { name: true },
    });
    expect(organization.name).toBe("Org A renamed");
  });

  it("writes a second row for the same jobKey in another organization", async () => {
    const first = await insertOutboxRow(
      organizationEntry(world.orgA.id, { keyHash: "invoices.render-pdf-aaa" }),
    );

    const second = await insertOutboxRow(
      organizationEntry(world.orgB.id, { keyHash: "invoices.render-pdf-bbb" }),
    );

    expect(second.duplicate).toBe(false);
    expect(second.outboxId).not.toBe(first.outboxId);
    expect(
      (await allRows()).map(({ organizationId }) => organizationId).sort(),
    ).toEqual([world.orgA.id, world.orgB.id].sort());
  });

  it("writes rows without a keyHash every time", async () => {
    const entry = organizationEntry(world.orgA.id, { keyHash: null });

    const first = await insertOutboxRow(entry);
    const second = await insertOutboxRow(entry);

    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(false);
    expect(await allRows()).toHaveLength(2);
  });

  it("writes a system row outside any tenant-scope bypass", async () => {
    const result = await insertOutboxRow(systemEntry());

    const rows = await allRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: result.outboxId,
      organizationId: null,
      job: "jobs.outbox-prune",
    });
  });

  it("writes a system row inside the caller's transaction", async () => {
    await prisma.$transaction((tx) => insertOutboxRow(systemEntry(), { tx }));

    expect(await allRows()).toHaveLength(1);
  });

  it("returns the first system row for a duplicate system keyHash", async () => {
    const first = await insertOutboxRow(
      systemEntry({ keyHash: "jobs.outbox-prune-0123" }),
    );

    const second = await insertOutboxRow(
      systemEntry({ keyHash: "jobs.outbox-prune-0123" }),
    );

    expect(second).toEqual({ outboxId: first.outboxId, duplicate: true });
    expect(await allRows()).toHaveLength(1);
  });

  it("sets availableAt to now plus delayMs", async () => {
    await insertOutboxRow(
      organizationEntry(world.orgA.id, { delayMs: 60000 }),
      { now: () => new Date("2026-11-28T10:00:00.000Z") },
    );

    const [row] = await allRows();
    expect(row?.availableAt).toEqual(new Date("2026-11-28T10:01:00.000Z"));
  });

  it("leaves availableAt to the database clock when there is no delay", async () => {
    const before = Date.now();

    await insertOutboxRow(organizationEntry(world.orgA.id, { delayMs: 0 }), {
      now: () => new Date("2020-01-01T00:00:00.000Z"),
    });

    const [row] = await allRows();
    expect(row?.availableAt.getTime()).toBeGreaterThan(before - 5000);
    expect(row?.availableAt.getTime()).toBeLessThan(Date.now() + 5000);
  });

  it("writes an organization row inside that organization's job scope", async () => {
    const result = await runInOrganizationScope(world.orgA.id, () =>
      insertOutboxRow(organizationEntry(world.orgA.id)),
    );

    const rows = await allRows();
    expect(rows.map(({ id }) => id)).toEqual([result.outboxId]);
    expect(rows[0]?.organizationId).toBe(world.orgA.id);
  });

  it("returns the first row for a duplicate inside that organization's job scope", async () => {
    const first = await insertOutboxRow(organizationEntry(world.orgA.id));

    const second = await runInOrganizationScope(world.orgA.id, () =>
      insertOutboxRow(organizationEntry(world.orgA.id)),
    );

    expect(second).toEqual({ outboxId: first.outboxId, duplicate: true });
  });
});

describe("outbox isolation between organizations", () => {
  it("a row inserted for A is not returned by a query for B", async () => {
    await insertOutboxRow(organizationEntry(world.orgA.id));

    expect(
      await prisma.jobOutbox.findMany({
        where: { organizationId: world.orgB.id },
      }),
    ).toEqual([]);
    expect(
      await prisma.jobOutbox.findMany({
        where: { organizationId: world.orgA.id },
      }),
    ).toHaveLength(1);
  });

  it("an insert for B leaves A's rows unchanged", async () => {
    await insertOutboxRow(organizationEntry(world.orgA.id));
    const before = await prisma.jobOutbox.findMany({
      where: { organizationId: world.orgA.id },
    });

    await insertOutboxRow(
      organizationEntry(world.orgB.id, { keyHash: "h1-b" }),
    );

    expect(
      await prisma.jobOutbox.findMany({
        where: { organizationId: world.orgA.id },
      }),
    ).toEqual(before);
  });

  it("deleting an organization deletes its rows only", async () => {
    await insertOutboxRow(organizationEntry(world.orgA.id));
    await insertOutboxRow(
      organizationEntry(world.orgB.id, { keyHash: "h1-b" }),
    );

    await prisma.organization.delete({ where: { id: world.orgA.id } });

    expect(
      (await allRows()).map(({ organizationId }) => organizationId),
    ).toEqual([world.orgB.id]);
  });
});

describe("isOutboxWriter on real clients", () => {
  it("accepts the Prisma client", () => {
    expect(isOutboxWriter(prisma)).toBe(true);
  });

  it("accepts a transaction client", async () => {
    const accepted = await prisma.$transaction(async (tx) =>
      isOutboxWriter(tx),
    );

    expect(accepted).toBe(true);
  });
});

describe("jobRuntime.enqueue on a real database", () => {
  it("writes the row through the outbox without a tx", async () => {
    const result = await jobRuntime.enqueue(
      organizationEntry(world.orgA.id),
      {},
    );

    expect((await allRows()).map(({ id }) => id)).toEqual([result.outboxId]);
  });

  it("writes in the caller's transaction and rolls back with it", async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        await jobRuntime.enqueue(organizationEntry(world.orgA.id), { tx });
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");

    expect(await allRows()).toEqual([]);
  });
});

describe("outbox envelope size cap", () => {
  it("stores an envelope of exactly maxEnvelopeBytes bytes", async () => {
    const entry = organizationEntry(world.orgA.id, {
      envelope: envelopeOfBytes(world.orgA.id, 600),
    });

    const result = await insertOutboxRow(entry, { maxEnvelopeBytes: 600 });

    expect((await allRows()).map(({ id }) => id)).toEqual([result.outboxId]);
  });

  it("rejects an envelope one byte over the cap, naming the job and the limit, and writes no row", async () => {
    const entry = organizationEntry(world.orgA.id, {
      envelope: envelopeOfBytes(world.orgA.id, 601),
    });

    const attempt = insertOutboxRow(entry, { maxEnvelopeBytes: 600 });

    await expect(attempt).rejects.toBeInstanceOf(JobPayloadError);
    await expect(attempt).rejects.toThrow("invoices.render-pdf");
    await expect(attempt).rejects.toThrow("600");
    expect(await allRows()).toEqual([]);
  });

  it("rejects an oversized envelope inside a transaction before writing anything", async () => {
    const entry = organizationEntry(world.orgA.id, {
      envelope: envelopeOfBytes(world.orgA.id, 601),
    });

    const outcome = await prisma.$transaction(async (tx) => {
      const error = await insertOutboxRow(entry, {
        tx,
        maxEnvelopeBytes: 600,
      }).catch((caught: unknown) => caught);
      const rowsInTx = await tx.jobOutbox.count({
        where: { organizationId: world.orgA.id },
      });
      return { error, rowsInTx };
    });

    expect(outcome.error).toBeInstanceOf(JobPayloadError);
    expect(outcome.rowsInTx).toBe(0);
    expect(await allRows()).toEqual([]);
  });

  it("counts UTF-8 bytes, so an envelope of multi-byte characters within the cap in characters is rejected", async () => {
    const sized = envelopeOfBytes(world.orgA.id, 700, "ż");
    expect(JSON.stringify(sized).length).toBeLessThan(600);

    await expect(
      insertOutboxRow(organizationEntry(world.orgA.id, { envelope: sized }), {
        maxEnvelopeBytes: 600,
      }),
    ).rejects.toBeInstanceOf(JobPayloadError);
    expect(await allRows()).toEqual([]);
  });

  it("stores an envelope of multi-byte characters exactly at the cap in bytes", async () => {
    const sized = envelopeOfBytes(world.orgA.id, 600, "ż");

    const result = await insertOutboxRow(
      organizationEntry(world.orgA.id, { envelope: sized }),
      { maxEnvelopeBytes: 600 },
    );

    expect((await allRows()).map(({ id }) => id)).toEqual([result.outboxId]);
  });

  it("rejects a multi-byte envelope one byte over the cap", async () => {
    const sized = envelopeOfBytes(world.orgA.id, 601, "ż");

    await expect(
      insertOutboxRow(organizationEntry(world.orgA.id, { envelope: sized }), {
        maxEnvelopeBytes: 600,
      }),
    ).rejects.toBeInstanceOf(JobPayloadError);
  });

  it("caps at 65536 bytes without the option", async () => {
    expect(OUTBOX_MAX_ENVELOPE_BYTES).toBe(65536);
    const atLimit = organizationEntry(world.orgA.id, {
      envelope: envelopeOfBytes(world.orgA.id, 65536),
    });
    const overLimit = organizationEntry(world.orgA.id, {
      keyHash: "h2",
      envelope: envelopeOfBytes(world.orgA.id, 65537),
    });

    const stored = await insertOutboxRow(atLimit);

    await expect(insertOutboxRow(overLimit)).rejects.toBeInstanceOf(
      JobPayloadError,
    );
    expect((await allRows()).map(({ id }) => id)).toEqual([stored.outboxId]);
  });
});

describe("system job inside an organization scope", () => {
  const MESSAGE =
    "system job jobs.outbox-prune cannot be enqueued inside an organization scope";

  it("rejects with JobOptionsError and writes no row", async () => {
    const attempt = runInOrganizationScope(world.orgA.id, () =>
      insertOutboxRow(systemEntry()),
    );

    await expect(attempt).rejects.toBeInstanceOf(JobOptionsError);
    await expect(attempt).rejects.toThrow(MESSAGE);
    expect(await allRows()).toEqual([]);
  });

  it("rejects inside the caller's transaction too", async () => {
    const attempt = runInOrganizationScope(world.orgA.id, () =>
      prisma.$transaction((tx) => insertOutboxRow(systemEntry(), { tx })),
    );

    await expect(attempt).rejects.toBeInstanceOf(JobOptionsError);
    await expect(attempt).rejects.toThrow(MESSAGE);
    expect(await allRows()).toEqual([]);
  });
});

describe("jobRuntime.enqueue envelope cap", () => {
  it("stores an envelope at JOBS_MAX_ENVELOPE_BYTES", async () => {
    const result = await jobRuntime.enqueue(
      organizationEntry(world.orgA.id, {
        envelope: envelopeOfBytes(world.orgA.id, 2048),
      }),
      {},
    );

    expect((await allRows()).map(({ id }) => id)).toEqual([result.outboxId]);
  });

  it("rejects an envelope over JOBS_MAX_ENVELOPE_BYTES although it is under the default cap", async () => {
    await expect(
      jobRuntime.enqueue(
        organizationEntry(world.orgA.id, {
          envelope: envelopeOfBytes(world.orgA.id, 2049),
        }),
        {},
      ),
    ).rejects.toBeInstanceOf(JobPayloadError);
    expect(await allRows()).toEqual([]);
  });
});
