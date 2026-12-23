import { randomUUID } from "node:crypto";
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

// WHY: Postgres looks for a deadlock only after a second of waiting. The shorter time applies
// to the connections of this file alone.
vi.hoisted(() => {
  const url = new URL(process.env.DATABASE_URL ?? "");
  url.searchParams.set("options", "-c deadlock_timeout=100ms");
  process.env.DATABASE_URL = url.toString();
});

import { prisma } from "@/shared/lib/prisma";
import { flushCallLog, recordCall } from "@/shared/lib/call-log";
import { recordOf } from "@/shared/lib/call-log/__tests__/call-log.fixture";
import { existingCallLog } from "@/shared/lib/call-log/shared-call-log";
import { flushCallLogOnShutdown } from "@/shared/lib/call-log/shutdown";
import { resetDatabase } from "../database";

const LONGER_THAN_DEADLOCK_TIMEOUT_MS = 400;
const INSERT = "INSERT%api_call_logs%";
const TRUNCATE = "TRUNCATE%";

let holder: Client;
let observer: Client;
let organizationId: string;

async function connect(): Promise<Client> {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  return client;
}

async function addOrganization(): Promise<void> {
  await prisma.organization.create({
    data: { id: organizationId, name: "Org A", slug: "org-a" },
  });
}

async function waitingForALock(statement: string): Promise<number> {
  const { rowCount } = await observer.query(
    `SELECT 1 FROM pg_stat_activity
     WHERE datname = current_database() AND wait_event_type = 'Lock'
       AND query LIKE $1`,
    [statement],
  );
  return rowCount ?? 0;
}

async function untilItWaits(statement: string): Promise<void> {
  await vi.waitFor(
    async () => expect(await waitingForALock(statement)).toBe(1),
    { timeout: 5000 },
  );
}

function pause(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, LONGER_THAN_DEADLOCK_TIMEOUT_MS);
  });
}

function resultOf(work: Promise<void>): Promise<string> {
  return work.then(() => "cleared", String);
}

// WHY: with the same organization back in place, a late row passes the foreign key and shows.
async function rowsWrittenAfterTheReset(): Promise<number> {
  await addOrganization();
  await flushCallLogOnShutdown(10_000);
  return prisma.apiCallLog.count({ where: { organizationId } });
}

beforeEach(async () => {
  organizationId = randomUUID();
  holder = await connect();
  observer = await connect();
  await resetDatabase();
  await addOrganization();
});

afterEach(async () => {
  vi.useRealTimers();
  await holder.end();
  await observer.end();
});

afterAll(async () => {
  await resetDatabase();
  await prisma.$disconnect();
});

describe("resetDatabase after calls that nobody waited for", () => {
  it("does not deadlock with the insert of a call", async () => {
    await holder.query("BEGIN");
    await holder.query("LOCK TABLE sessions IN ACCESS SHARE MODE");
    recordCall(recordOf({ organizationId }));

    const reset = resultOf(resetDatabase());
    await untilItWaits(TRUNCATE);
    const flushed = flushCallLog();
    await pause();
    const insertsBehindTheTruncate = await waitingForALock(INSERT);
    await holder.query("COMMIT");

    await expect(reset).resolves.toBe("cleared");
    await flushed;
    expect(insertsBehindTheTruncate).toBe(0);
  });

  it("does not truncate while an insert is held open", async () => {
    await holder.query("BEGIN");
    await holder.query("SELECT id FROM organizations FOR UPDATE");
    recordCall(recordOf({ organizationId }));
    const flushed = flushCallLog();
    await untilItWaits(INSERT);

    const reset = resultOf(resetDatabase());
    await pause();
    const truncatesBehindTheInsert = await waitingForALock(TRUNCATE);
    await holder.query("COMMIT");

    await expect(reset).resolves.toBe("cleared");
    await flushed;
    expect(truncatesBehindTheInsert).toBe(0);
    await expect(rowsWrittenAfterTheReset()).resolves.toBe(0);
  });

  it("leaves no row of a call to be written later", async () => {
    recordCall(recordOf({ organizationId }));
    await resetDatabase();

    await expect(rowsWrittenAfterTheReset()).resolves.toBe(0);
  });

  it("leaves no sum of merged refusals to be written later", async () => {
    const refusal = recordOf({
      organizationId,
      status: 429,
      outcome: "rate_limited",
      refusal: true,
    });
    recordCall(refusal);
    recordCall(refusal);
    recordCall(refusal);
    await flushCallLog();
    await resetDatabase();

    await expect(rowsWrittenAfterTheReset()).resolves.toBe(0);
  });

  it("clears the database when timers are faked", async () => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "setInterval", "Date", "performance"],
    });
    recordCall(recordOf({ organizationId }));
    await resetDatabase();
    vi.useRealTimers();

    await expect(rowsWrittenAfterTheReset()).resolves.toBe(0);
  });

  it("clears the database when the call cannot be written", async () => {
    recordCall(recordOf({ organizationId: randomUUID() }));

    await expect(resultOf(resetDatabase())).resolves.toBe("cleared");
    await expect(prisma.organization.count()).resolves.toBe(0);
  });

  it("starts no call log in a file that records no call", async () => {
    Reflect.deleteProperty(globalThis, Symbol.for("gatojs.call-log"));
    await resetDatabase();

    expect(existingCallLog()).toBeUndefined();
  });
});
