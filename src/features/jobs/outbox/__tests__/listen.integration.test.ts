import { Client } from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import type { JobOutboxEntry } from "@/shared/lib/jobs";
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
import { insertOutboxRow } from "../insert";
import { listenForOutbox } from "../listen";

const QUIET_WINDOW_MS = 1000;

let orgA: { id: string };
let listener: Client;
let received: string[];

function entry(
  organizationId: string | null,
  keyHash: string | null = null,
): JobOutboxEntry {
  return {
    job: organizationId === null ? "jobs.outbox-prune" : "invoices.render-pdf",
    organizationId,
    envelope: {
      v: 1,
      organizationId,
      actorUserId: null,
      serviceMode: false,
      cause: null,
      trace: null,
      failedReportedAt: null,
      payload: {},
    },
    keyHash,
    coalesceKey: null,
    traceparent: null,
    delayMs: 0,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitUntil(
  predicate: () => boolean,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate() && Date.now() < deadline) {
    await sleep(20);
  }
}

async function rowCount(): Promise<number> {
  return withoutTenantScope("test: count outbox rows", () =>
    prisma.jobOutbox.count(),
  );
}

function listenerProcessId(): number {
  const { processID } = listener as Client & { processID: number };
  return processID;
}

function connectionString(): string {
  return process.env.DATABASE_URL ?? "";
}

beforeEach(async () => {
  await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
  await resetDatabase();
  const alice = await createUser({ email: "alice@a.example" });
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: alice.id, role: "owner" }],
  });
  received = [];
  listener = new Client({ connectionString: connectionString() });
  await listener.connect();
  listener.on("notification", (message) => {
    received.push(message.channel);
  });
  await listener.query("LISTEN gato_job_outbox");
});

afterEach(async () => {
  await listener.end();
});

afterAll(async () => {
  await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
  await prisma.$disconnect();
});

describe("outbox notifications on a real database", () => {
  it("a committed insert in a tx notifies once, only after the commit", async () => {
    const seenBeforeCommit = await prisma.$transaction(
      async (tx) => {
        await insertOutboxRow(entry(orgA.id, "h1"), { tx });
        await sleep(300);
        return received.length;
      },
      { timeout: 10_000 },
    );

    await waitUntil(() => received.length > 0, QUIET_WINDOW_MS);
    await sleep(200);

    expect(seenBeforeCommit).toBe(0);
    expect(received).toEqual(["gato_job_outbox"]);
    expect(await rowCount()).toBe(1);
  });

  it("an insert in a tx that rolls back writes no row and sends no notification", async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        await insertOutboxRow(entry(orgA.id, "h1"), { tx });
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");

    await sleep(QUIET_WINDOW_MS);

    expect(received).toEqual([]);
    expect(await rowCount()).toBe(0);
  });

  it("an insert without a tx notifies once", async () => {
    await insertOutboxRow(entry(orgA.id));

    await waitUntil(() => received.length > 0, QUIET_WINDOW_MS);
    await sleep(200);

    expect(received).toEqual(["gato_job_outbox"]);
  });

  it("a system insert notifies once", async () => {
    await insertOutboxRow(entry(null));

    await waitUntil(() => received.length > 0, QUIET_WINDOW_MS);
    await sleep(200);

    expect(received).toEqual(["gato_job_outbox"]);
  });

  it("an insert inside an organization job scope writes the row without a notification", async () => {
    await runInOrganizationScope(orgA.id, () =>
      insertOutboxRow(entry(orgA.id)),
    );

    await sleep(QUIET_WINDOW_MS);

    expect(received).toEqual([]);
    expect(await rowCount()).toBe(1);
  });
});

describe("listenForOutbox with a real pg client", () => {
  it("wakes once for a committed insert", async () => {
    let wakes = 0;
    const outbox = await listenForOutbox({
      createClient: () => new Client({ connectionString: connectionString() }),
      onWake: async () => {
        wakes += 1;
      },
      pollIntervalMs: 60_000,
    });

    try {
      await insertOutboxRow(entry(orgA.id));
      await waitUntil(() => wakes > 0, QUIET_WINDOW_MS);
      await sleep(200);

      expect(wakes).toBe(1);
    } finally {
      await outbox.close();
    }
  });

  it("does not wake for a rolled-back insert", async () => {
    let wakes = 0;
    const outbox = await listenForOutbox({
      createClient: () => new Client({ connectionString: connectionString() }),
      onWake: async () => {
        wakes += 1;
      },
      pollIntervalMs: 60_000,
    });

    try {
      await expect(
        prisma.$transaction(async (tx) => {
          await insertOutboxRow(entry(orgA.id), { tx });
          throw new Error("rollback");
        }),
      ).rejects.toThrow("rollback");
      await sleep(QUIET_WINDOW_MS);

      expect(wakes).toBe(0);
    } finally {
      await outbox.close();
    }
  });

  it("listens again after the server terminates its connection", async () => {
    let wakes = 0;
    const outbox = await listenForOutbox({
      createClient: () => new Client({ connectionString: connectionString() }),
      onWake: async () => {
        wakes += 1;
      },
      pollIntervalMs: 60_000,
      reconnect: { initialMs: 100, maxMs: 1000 },
    });

    try {
      await prisma.$queryRawUnsafe(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE query = 'LISTEN gato_job_outbox' AND pid <> $1",
        listenerProcessId(),
      );
      await waitUntil(() => wakes > 0, 5000);

      expect(wakes).toBe(1);

      await insertOutboxRow(entry(orgA.id));
      await waitUntil(() => wakes > 1, 5000);
      await sleep(200);

      expect(wakes).toBe(2);
    } finally {
      await outbox.close();
    }
  });
});
