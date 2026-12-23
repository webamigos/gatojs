import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { session, prefix } = vi.hoisted(() => {
  const jobsPrefix = `overview_scope_${Math.random().toString(36).slice(2, 10)}_test`;
  process.env.JOBS_PREFIX = jobsPrefix;
  return {
    prefix: jobsPrefix,
    session: {
      value: null as null | {
        user: { id: string; role: string };
        session: { id: string; activeOrganizationId: string | null };
      },
    },
  };
});

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/shared/lib/prisma", async (importOriginal) =>
  (await import("@/test/integration/query-scopes")).withSeenQueries(
    await importOriginal(),
  ),
);
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: async () => session.value } },
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

import type { JobEnvelope } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { scopesOf, seenQueries } from "@/test/integration/query-scopes";
import { devtoolsJobsOverview } from "../devtools-overview";

const redisUrl = process.env.INTEGRATION_REDIS_URL;
const PRUNE = "jobs.outbox-prune";

describe.skipIf(!redisUrl)("devtoolsJobsOverview in the request scope", () => {
  let client: Redis;
  let queue: Queue;
  let worker: Worker;
  let alice: { id: string };
  let orgA: { id: string };
  let orgB: { id: string };

  async function signInAs(role: string): Promise<void> {
    const { id } = await createSession({
      userId: alice.id,
      activeOrganizationId: orgA.id,
    });
    session.value = {
      user: { id: alice.id, role },
      session: { id, activeOrganizationId: orgA.id },
    };
  }

  async function failJobOf(organizationId: string): Promise<void> {
    const envelope: JobEnvelope = {
      v: 1,
      organizationId,
      actorUserId: null,
      serviceMode: false,
      cause: null,
      trace: null,
      failedReportedAt: null,
      payload: {},
    };
    await queue.add("job", envelope, { jobId: "failed-of-b" });
    const job = await worker.getNextJob("token-1");
    await job?.moveToFailed(new Error("smtp timeout"), "token-1", false);
  }

  beforeEach(async () => {
    client = new Redis(redisUrl ?? "", { maxRetriesPerRequest: null });
    queue = new Queue(PRUNE, { connection: client, prefix });
    worker = new Worker(PRUNE, async () => undefined, {
      connection: client,
      prefix,
      autorun: false,
    });
    await resetDatabase();
    session.value = null;
    alice = await createUser({ email: "alice@a.example", role: "admin" });
    orgA = await createOrganization({
      name: "Org A",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [{ userId: alice.id, role: "owner" }],
    });
    orgB = await createOrganization({
      name: "Org B",
      createdAt: new Date("2026-02-01T00:00:00.000Z"),
      members: [],
    });
    seenQueries.length = 0;
  });

  afterEach(async () => {
    await worker.close(true);
    await queue.close();
    const keys = await client.keys(`${prefix}:*`);
    if (keys.length > 0) {
      await client.del(...keys);
    }
    await client.quit();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("counts the failed job of B without naming B", async () => {
    await failJobOf(orgB.id);
    await signInAs("admin");

    const result = await devtoolsJobsOverview();

    expect(result).toMatchObject({
      success: true,
      data: {
        counts: { [PRUNE]: { waiting: 0, failed: 1 } },
        workers: { live: [], noWorkerRunning: true },
      },
    });
    expect(JSON.stringify(result)).not.toContain("Org B");
    expect(JSON.stringify(result)).not.toContain(orgB.id);
  });

  it("runs the overview in the scope of A, after a context read without one", async () => {
    await signInAs("admin");

    await devtoolsJobsOverview();

    expect(scopesOf("Member.findFirst")).toEqual([null, orgA.id]);
  });

  it("reads no overview for an owner who is not a global admin", async () => {
    await signInAs("user");

    await expect(devtoolsJobsOverview()).rejects.toMatchObject({
      digest: "NEXT_HTTP_ERROR_FALLBACK;404",
    });
    expect(scopesOf("JobOutbox.aggregate")).toEqual([]);
  });
});
