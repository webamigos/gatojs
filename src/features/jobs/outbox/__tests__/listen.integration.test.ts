import { Client } from "pg";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { z } from "zod";
import type { JobOutboxEntry, RegisteredJob } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import {
  runInOrganizationScope,
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { insertOutboxRow } from "../insert";
import { listenForOutbox } from "../listen";
import { createOutboxRelay } from "../relay";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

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

describe("an enqueue inside the request scope of organization A", () => {
  function inA<T>(fn: () => Promise<T>): Promise<T> {
    return runInRequestOrganization({ organizationId: orgA.id }, fn);
  }

  function storedOrganizations() {
    return withoutTenantScope("test: read outbox rows", () =>
      prisma.jobOutbox.findMany({ select: { organizationId: true } }),
    );
  }

  it("of a job of A writes one row and wakes the relay once", async () => {
    await inA(() => insertOutboxRow(entry(orgA.id)));

    await waitUntil(() => received.length > 0, QUIET_WINDOW_MS);
    await sleep(200);

    expect(received).toEqual(["gato_job_outbox"]);
    expect(await storedOrganizations()).toEqual([{ organizationId: orgA.id }]);
  });

  it("of a job of A in the caller's transaction wakes the relay after the commit", async () => {
    await inA(() =>
      prisma.$transaction((tx) => insertOutboxRow(entry(orgA.id), { tx })),
    );

    await waitUntil(() => received.length > 0, QUIET_WINDOW_MS);
    await sleep(200);

    expect(received).toEqual(["gato_job_outbox"]);
    expect(await storedOrganizations()).toEqual([{ organizationId: orgA.id }]);
  });

  it("of a system job writes one row without an organization", async () => {
    await inA(() => insertOutboxRow(entry(null)));

    expect(await storedOrganizations()).toEqual([{ organizationId: null }]);
  });

  it("of a job of B is refused and leaves no row", async () => {
    const orgB = await createOrganization({
      name: "Org B",
      createdAt: new Date("2026-02-01T00:00:00.000Z"),
      members: [],
    });

    await expect(
      inA(() => insertOutboxRow(entry(orgB.id))),
    ).rejects.toMatchObject({
      name: "TenantScopeError",
      model: "JobOutbox",
    });

    expect(await storedOrganizations()).toEqual([]);
  });

  it("of a job of A inside a job scope of A writes the row and does not wake the relay", async () => {
    await inA(() =>
      runInOrganizationScope(orgA.id, () => insertOutboxRow(entry(orgA.id))),
    );

    await sleep(QUIET_WINDOW_MS);

    expect(received).toEqual([]);
    expect(await storedOrganizations()).toEqual([{ organizationId: orgA.id }]);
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
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND query = 'LISTEN gato_job_outbox' AND pid <> $1",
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

describe("a relay that is woken once", () => {
  const DELIVER = "webhooks.deliver";
  const MAIL = "jobs.send-system-mail";
  const POLL_NEVER_MS = 600_000;

  const jobs = [DELIVER, MAIL].map((name): RegisteredJob => ({
    name,
    module: "jobs-test",
    definition: {
      scope: "organization",
      payload: z.object({}),
      run: () => undefined,
    },
  }));

  async function createDueRows(
    job: string,
    count: number,
    createdAt: string,
  ): Promise<void> {
    await withoutTenantScope("test: seed due outbox rows", () =>
      prisma.jobOutbox.createMany({
        data: Array.from({ length: count }, () => ({
          organizationId: orgA.id,
          job,
          envelope: {
            v: 1,
            organizationId: orgA.id,
            actorUserId: null,
            serviceMode: false,
            cause: null,
            trace: null,
            failedReportedAt: null,
            payload: {},
          },
          createdAt: new Date(createdAt),
          availableAt: new Date(createdAt),
        })),
      }),
    );
  }

  async function rowsLeft(): Promise<number> {
    return withoutTenantScope("test: count waiting outbox rows", () =>
      prisma.jobOutbox.count({ where: { dispatchedAt: null } }),
    );
  }

  async function startRelay(add: () => Promise<void> = async () => undefined) {
    const added: { job: string; jobId: string }[] = [];
    const relay = createOutboxRelay({
      jobs,
      queue: {
        add: async (job, _envelope, options) => {
          added.push({ job, jobId: String(options.jobId) });
          await add();
          return { id: options.jobId };
        },
      },
    });
    const outbox = await listenForOutbox({
      createClient: () => new Client({ connectionString: connectionString() }),
      onWake: () => relay.dispatchBatch(),
      pollIntervalMs: POLL_NEVER_MS,
    });
    return { added, outbox };
  }

  function wakeOnce(): Promise<unknown> {
    return listener.query("NOTIFY gato_job_outbox");
  }

  it("dispatches all of 250 due rows", async () => {
    await createDueRows(DELIVER, 250, "2026-01-10T10:00:00.000Z");
    const { added, outbox } = await startRelay();

    try {
      await wakeOnce();
      await waitUntil(() => added.length >= 250, 8000);
      await sleep(300);
    } finally {
      await outbox.close();
    }

    expect(added).toHaveLength(250);
    expect(await rowsLeft()).toBe(0);
  });

  it("dispatches 1000 deliveries and a newer mail, the mail in the first 100", async () => {
    await createDueRows(DELIVER, 1000, "2026-01-10T10:00:00.000Z");
    await createDueRows(MAIL, 1, "2026-01-10T11:00:00.000Z");
    const { added, outbox } = await startRelay();

    try {
      await wakeOnce();
      await waitUntil(() => added.length >= 1001, 12_000);
      await sleep(300);
    } finally {
      await outbox.close();
    }

    expect(added.slice(0, 100).map(({ job }) => job)).toContain(MAIL);
    expect(added).toHaveLength(1001);
    expect(await rowsLeft()).toBe(0);
  }, 30_000);

  it("tries one batch per wake while the queue is down", async () => {
    await createDueRows(DELIVER, 250, "2026-01-10T10:00:00.000Z");
    const { added, outbox } = await startRelay(async () => {
      throw new Error("redis down");
    });

    try {
      await wakeOnce();
      await waitUntil(() => added.length >= 100, 8000);
      await sleep(QUIET_WINDOW_MS);
      expect(added).toHaveLength(100);

      await wakeOnce();
      await waitUntil(() => added.length >= 200, 8000);
      await sleep(QUIET_WINDOW_MS);
      expect(added).toHaveLength(200);
    } finally {
      await outbox.close();
    }

    expect(await rowsLeft()).toBe(250);
  });

  it("shares 1000 due rows with a second relay, each row added once", async () => {
    await createDueRows(DELIVER, 500, "2026-01-10T10:00:00.000Z");
    await createDueRows(MAIL, 500, "2026-01-10T10:00:00.000Z");
    const first = await startRelay();
    const second = await startRelay();
    const added = () => [...first.added, ...second.added];

    try {
      await wakeOnce();
      await waitUntil(() => added().length >= 1000, 12_000);
      await sleep(300);
    } finally {
      await first.outbox.close();
      await second.outbox.close();
    }

    expect(added()).toHaveLength(1000);
    expect(new Set(added().map(({ jobId }) => jobId)).size).toBe(1000);
    expect(await rowsLeft()).toBe(0);
  }, 30_000);
});
