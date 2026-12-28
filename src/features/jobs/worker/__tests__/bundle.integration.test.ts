import {
  spawn,
  spawnSync,
  type ChildProcess,
  type SpawnSyncReturns,
} from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { Queue } from "bullmq";
import { build as bundle, type Metafile } from "esbuild";
import { Redis } from "ioredis";
import { Client } from "pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { checkWorkerMetafile } from "../bundle-check";
import { workerBuildOptions } from "../esbuild-options";

const uploadsInstalled = existsSync(
  path.join(process.cwd(), "src/features/uploads/module.ts"),
);
const root = process.cwd();
const TSX = path.join(root, "node_modules", ".bin", "tsx");
const BUILD = path.join(root, "src/features/jobs/worker/build.ts");
const BUNDLE = path.join(root, ".worker", "worker.mjs");

const PRUNE = "jobs.outbox-prune";
const OUTBOX_CHANNEL = "gato_job_outbox";
const WAIT = { timeout: 20_000, interval: 100 };

const redisUrl = process.env.INTEGRATION_REDIS_URL;
const databaseUrl = process.env.DATABASE_URL ?? "";

interface WorkerHandle {
  child: ChildProcess;
  port: number;
  output(): string;
  exited: Promise<number | null>;
}

let build: SpawnSyncReturns<string>;
let prefix: string;
let redis: Redis;
let lockClient: Client | undefined;
let workers: WorkerHandle[];
let queue: Queue;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

const DASHBOARD_PASSWORD = "correct-horse-battery-staple";
const DASHBOARD_AUTHORIZATION = `Basic ${Buffer.from(`admin:${DASHBOARD_PASSWORD}`).toString("base64")}`;

async function startBundle(
  extraEnv: Record<string, string> = {},
): Promise<WorkerHandle> {
  const port = await freePort();
  const baseEnv: NodeJS.ProcessEnv = { ...process.env };
  delete baseEnv.JOBS_DASHBOARD_USER;
  delete baseEnv.JOBS_DASHBOARD_PASSWORD;
  delete baseEnv.JOBS_DASHBOARD_READ_ONLY;
  const child = spawn(process.execPath, [BUNDLE], {
    cwd: os.tmpdir(),
    env: {
      ...baseEnv,
      ...extraEnv,
      NODE_ENV: "test",
      REDIS_URL: redisUrl,
      JOBS_PREFIX: prefix,
      JOBS_WORKER_PORT: String(port),
      JOBS_SHUTDOWN_TIMEOUT_MS: "20000",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let collected = "";
  child.stdout?.on("data", (chunk: Buffer) => {
    collected += chunk.toString();
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    collected += chunk.toString();
  });
  const exited = new Promise<number | null>((resolve) => {
    child.once("exit", (code) => resolve(code));
  });
  const handle = { child, port, output: () => collected, exited };
  workers.push(handle);
  await expect
    .poll(async () => (await healthStatus(port)) ?? collected, WAIT)
    .toBe(200);
  return handle;
}

async function healthStatus(port: number): Promise<number | undefined> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/health`);
    return response.status;
  } catch {
    return undefined;
  }
}

function heartbeatKeyOf(worker: WorkerHandle): string {
  return `${prefix}:workers:${os.hostname()}-${worker.child.pid}`;
}

async function waitForHeartbeatKey(worker: WorkerHandle): Promise<void> {
  await expect.poll(() => redis.exists(heartbeatKeyOf(worker)), WAIT).toBe(1);
}

async function insertStaleDispatchedRow(): Promise<string> {
  const id = randomUUID();
  await prisma.$executeRaw`
    INSERT INTO job_outbox (id, job, envelope, dispatched_at, available_at, created_at)
    VALUES (${id}::uuid, ${"jobs.unknown-stale"}, '{}'::jsonb,
            now() - interval '30 days', now() - interval '30 days', now() - interval '30 days')`;
  return id;
}

async function staleRowExists(id: string): Promise<boolean> {
  const rows = await prisma.$queryRaw<
    Array<{ n: number }>
  >`SELECT count(*)::int AS n FROM job_outbox WHERE id = ${id}::uuid`;
  return rows[0]?.n === 1;
}

async function holdLockOn(id: string): Promise<void> {
  lockClient = new Client({ connectionString: databaseUrl });
  await lockClient.connect();
  await lockClient.query("BEGIN");
  await lockClient.query("SELECT id FROM job_outbox WHERE id = $1 FOR UPDATE", [
    id,
  ]);
}

async function releaseLock(): Promise<void> {
  await lockClient?.query("ROLLBACK");
  await lockClient?.end();
  lockClient = undefined;
}

async function enqueuePrune(): Promise<string> {
  const id = randomUUID();
  const envelope = JSON.stringify({
    v: 1,
    organizationId: null,
    actorUserId: null,
    serviceMode: false,
    cause: null,
    trace: null,
    failedReportedAt: null,
    payload: {},
  });
  await prisma.$executeRaw`
    INSERT INTO job_outbox (id, job, envelope)
    VALUES (${id}::uuid, ${PRUNE}, ${envelope}::jsonb)`;
  await prisma.$executeRawUnsafe(`NOTIFY ${OUTBOX_CHANNEL}`);
  return id;
}

async function dispatched(id: string): Promise<boolean> {
  const rows = await prisma.$queryRaw<
    Array<{ done: boolean }>
  >`SELECT dispatched_at IS NOT NULL AS done FROM job_outbox WHERE id = ${id}::uuid`;
  return rows[0]?.done === true;
}

async function counts(): Promise<{ active: number; waiting: number }> {
  const { active, waiting } = await queue.getJobCounts("active", "waiting");
  return { active: active ?? 0, waiting: waiting ?? 0 };
}

async function deleteKeysUnderPrefix(): Promise<void> {
  const keys = await redis.keys(`${prefix}:*`);
  if (keys.length > 0) {
    await redis.del(...keys);
  }
}

beforeAll(() => {
  build = spawnSync(TSX, [BUILD], {
    cwd: root,
    env: process.env,
    encoding: "utf8",
    timeout: 240_000,
  });
}, 250_000);

afterAll(async () => {
  await prisma.$disconnect();
});

describe.skipIf(!redisUrl)("worker bundle as a child process", () => {
  beforeEach(async () => {
    expect(build.status).toBe(0);
    await resetDatabase();
    prefix = `t9b_bundle_${randomUUID().slice(0, 8)}_test`;
    expect(prefix.endsWith("_test")).toBe(true);
    workers = [];
    redis = new Redis(redisUrl ?? "", { maxRetriesPerRequest: null });
    queue = new Queue(PRUNE, { connection: redis, prefix });
  });

  afterEach(async () => {
    await releaseLock().catch(() => undefined);
    for (const worker of workers) {
      worker.child.kill("SIGKILL");
    }
    await Promise.all(workers.map((worker) => worker.exited));
    await queue.close();
    await deleteKeysUnderPrefix();
    await redis.quit();
  });

  it("completes an enqueued job end to end and marks the outbox row dispatched", async () => {
    const stale = await insertStaleDispatchedRow();
    await startBundle();

    const outboxId = await enqueuePrune();

    await expect.poll(() => staleRowExists(stale), WAIT).toBe(false);
    expect(await dispatched(outboxId)).toBe(true);
    await expect.poll(counts, WAIT).toStrictEqual({ active: 0, waiting: 0 });
  });

  it("answers /health 200 while running and writes a heartbeat key with a TTL of 1 to 30 s", async () => {
    const worker = await startBundle();
    await waitForHeartbeatKey(worker);

    const status = await healthStatus(worker.port);
    const ttl = await redis.ttl(heartbeatKeyOf(worker));
    const keys = await redis.keys(`${prefix}:workers:*`);

    expect(status).toBe(200);
    expect(ttl).toBeGreaterThanOrEqual(1);
    expect(ttl).toBeLessThanOrEqual(30);
    expect(keys).toStrictEqual([heartbeatKeyOf(worker)]);
  });

  it("exits 0 on SIGTERM when idle and removes its heartbeat key", async () => {
    const worker = await startBundle();
    await waitForHeartbeatKey(worker);

    worker.child.kill("SIGTERM");
    const code = await worker.exited;

    expect({ code, output: worker.output() }).toMatchObject({ code: 0 });
    expect(await redis.exists(heartbeatKeyOf(worker))).toBe(0);
    expect(await healthStatus(worker.port)).toBeUndefined();
  });

  it("waits for an in-flight job on SIGTERM, reports 503 while draining, then exits 0 with the job completed", async () => {
    const stale = await insertStaleDispatchedRow();
    await holdLockOn(stale);
    const worker = await startBundle();
    await enqueuePrune();
    await expect.poll(counts, WAIT).toStrictEqual({ active: 1, waiting: 0 });

    worker.child.kill("SIGTERM");
    await expect.poll(() => healthStatus(worker.port), WAIT).toBe(503);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const exitedWhileInFlight = worker.child.exitCode !== null;
    const staleWhileInFlight = await staleRowExists(stale);
    await releaseLock();
    const code = await worker.exited;

    expect(exitedWhileInFlight).toBe(false);
    expect(staleWhileInFlight).toBe(true);
    expect({ code, output: worker.output() }).toMatchObject({ code: 0 });
    expect(await staleRowExists(stale)).toBe(false);
    expect(await counts()).toStrictEqual({ active: 0, waiting: 0 });
  });

  it("runs a globalConcurrency 1 job once at a time across two worker processes", async () => {
    const stale = await insertStaleDispatchedRow();
    await holdLockOn(stale);
    const first = await startBundle();
    const second = await startBundle();
    await enqueuePrune();
    await enqueuePrune();
    await expect.poll(counts, WAIT).toStrictEqual({ active: 1, waiting: 1 });

    await new Promise((resolve) => setTimeout(resolve, 2000));
    const whileBlocked = await counts();
    const heartbeats = await redis.keys(`${prefix}:workers:*`);
    await releaseLock();

    expect(whileBlocked).toStrictEqual({ active: 1, waiting: 1 });
    expect(heartbeats.sort()).toStrictEqual(
      [heartbeatKeyOf(first), heartbeatKeyOf(second)].sort(),
    );
    await expect.poll(counts, WAIT).toStrictEqual({ active: 0, waiting: 0 });
    expect(await staleRowExists(stale)).toBe(false);
  });

  it("answers 404 for /admin/queues and 200 for /health when no dashboard credentials are set", async () => {
    const worker = await startBundle();

    const dashboard = await fetch(
      `http://127.0.0.1:${worker.port}/admin/queues`,
      { headers: { authorization: DASHBOARD_AUTHORIZATION } },
    );

    expect(dashboard.status).toBe(404);
    expect(await healthStatus(worker.port)).toBe(200);
  });

  it("serves the dashboard behind Basic Auth with a reachable UI asset", async () => {
    const worker = await startBundle({
      JOBS_DASHBOARD_USER: "admin",
      JOBS_DASHBOARD_PASSWORD: DASHBOARD_PASSWORD,
    });
    const base = `http://127.0.0.1:${worker.port}`;

    const anonymous = await fetch(`${base}/admin/queues`);
    const page = await fetch(`${base}/admin/queues`, {
      headers: { authorization: DASHBOARD_AUTHORIZATION },
    });
    const html = await page.text();
    const assetPath = /(?:src|href)="([^"]*\.(?:js|css))"/.exec(html)?.[1];
    const asset = await fetch(
      new URL(assetPath ?? "missing-asset", `${base}/admin/queues/`),
      { headers: { authorization: DASHBOARD_AUTHORIZATION } },
    );

    expect(anonymous.status).toBe(401);
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toMatch(/^text\/html/);
    expect(assetPath).toBeDefined();
    expect(asset.status).toBe(200);
    expect(await healthStatus(worker.port)).toBe(200);
  });

  it("lists the job queues of the worker in the dashboard API", async () => {
    const worker = await startBundle({
      JOBS_DASHBOARD_USER: "admin",
      JOBS_DASHBOARD_PASSWORD: DASHBOARD_PASSWORD,
    });

    const response = await fetch(
      `http://127.0.0.1:${worker.port}/admin/queues/api/queues`,
      { headers: { authorization: DASHBOARD_AUTHORIZATION } },
    );
    const body = (await response.json()) as { queues: Array<{ name: string }> };

    expect(response.status).toBe(200);
    expect(body.queues.map((entry) => entry.name)).toContain(PRUNE);
  });
});

const SAVE_IN_JOB = `
import { modules } from "@/modules.data.generated";
import * as uploads from "@/features/uploads/api";
import { runInJobScope } from "@/shared/lib/jobs";
import { createTestJobContext } from "@/shared/lib/jobs/testing";
import { prisma } from "@/shared/lib/prisma";
import { runInOrganizationScope } from "@/shared/lib/tenant-scope";

const purpose = {
  key: "test-photo",
  mimeTypes: ["image/png"],
  maxBytes: 1048576,
  visibility: "organization",
};
(modules as unknown[]).push({
  key: "test-files",
  nav: [],
  routePrefixes: [],
  uploadPurposes: [
    purpose,
    { ...purpose, key: "test-thumbnail", resizeImage: { maxWidth: 100 } },
  ],
});

const [organizationId, actorUserId, purposeKey] = process.argv.slice(2);
const context = createTestJobContext({
  organizationId: String(organizationId),
  actorUserId,
});
const saved = await runInOrganizationScope(context.organizationId, () =>
  runInJobScope(() =>
    uploads.saveUpload(context, {
      purpose: String(purposeKey),
      fileName: "pixel.png",
      content: new Uint8Array(
        Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
          "base64",
        ),
      ),
    }),
  ),
);
if (saved.ok) {
  await saved.afterCommit();
}
await prisma.$disconnect();
process.stdout.write("RESULT " + JSON.stringify(saved));
`;

describe.skipIf(!uploadsInstalled)("a file saved in the worker bundle", () => {
  // WHY: Node looks for packages next to the bundle, so it runs outside the repository, where
  // sharp is missing as in the worker image.
  let directory: string;
  let outfile: string;
  let storagePath: string;
  let metafile: Metafile | undefined;
  let organizationId: string;
  let annaId: string;

  function saveInWorker(purpose: string) {
    const run = spawnSync(
      process.execPath,
      [outfile, organizationId, annaId, purpose],
      {
        cwd: directory,
        env: {
          ...process.env,
          STORAGE_PROVIDER: "local",
          STORAGE_LOCAL_PATH: storagePath,
        },
        encoding: "utf8",
        timeout: 30_000,
      },
    );
    const result = run.stdout.split("RESULT ")[1];
    return result === undefined ? run.stderr : JSON.parse(result);
  }

  // WHY: raw SQL, because a project may have the jobs module without the uploads model.
  function savedRows() {
    return prisma.$queryRaw<{ author: string; key: string; size: number }[]>`
      SELECT uploaded_by_id::text AS author, key, size
      FROM uploads WHERE organization_id = ${organizationId}::uuid`;
  }

  beforeAll(async () => {
    directory = mkdtempSync(path.join(os.tmpdir(), "worker-uploads-"));
    outfile = path.join(directory, "save-in-job.mjs");
    storagePath = path.join(directory, "files");
    ({ metafile } = await bundle({
      ...workerBuildOptions({ root, outfile }),
      entryPoints: undefined,
      stdin: {
        contents: SAVE_IN_JOB,
        resolveDir: root,
        sourcefile: "save-in-job.ts",
        loader: "ts",
      },
      logLevel: "silent",
    }));
  });

  beforeEach(async () => {
    await resetDatabase();
    ({ id: annaId } = await createUser({ email: "anna@example.com" }));
    ({ id: organizationId } = await createOrganization({
      name: "Acme",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [{ userId: annaId, role: "owner" }],
    }));
  });

  afterAll(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it("is stored for a purpose without resizeImage", async () => {
    const saved = saveInWorker("test-photo");

    expect(saved).toMatchObject({
      ok: true,
      upload: { mimeType: "image/png", size: 70 },
    });
    const [row] = await savedRows();
    expect(row).toMatchObject({ author: annaId, size: 70 });
    expect(row?.key).toBe(
      `orgs/${organizationId}/test-photo/${saved.upload.id}.png`,
    );
    expect(
      readFileSync(path.join(storagePath, row?.key ?? "")).byteLength,
    ).toBe(70);
  });

  it("is refused with uploads.resize-unavailable for a purpose with resizeImage", async () => {
    const saved = saveInWorker("test-thumbnail");

    expect(saved).toEqual({
      ok: false,
      code: "uploads.resize-unavailable",
    });
    expect(await savedRows()).toEqual([]);
    expect(
      existsSync(
        path.join(storagePath, "orgs", organizationId, "test-thumbnail"),
      ),
    ).toBe(false);
  });

  it("needs nothing that the worker may not import", () => {
    expect(metafile && checkWorkerMetafile(metafile)).toEqual([]);
    expect(Object.keys(metafile?.inputs ?? {})).toContain(
      "src/features/uploads/services/store-upload.ts",
    );
  });
});
