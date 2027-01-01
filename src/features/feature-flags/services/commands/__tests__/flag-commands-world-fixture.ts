import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync } from "node:fs";
import path from "node:path";
import { serializeSignedCookie } from "better-call";
import { Client } from "pg";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { pause } from "@/test/integration/pause";
import { savedFlagValues } from "../../saved-flag-values";
import { deliveredEvents, queue } from "./flag-commands-registry-fixture";

export const auditLogsAndJobsInstalled = ["audit-logs", "jobs"].every((name) =>
  existsSync(path.join(process.cwd(), "src/features", name, "module.ts")),
);

interface AuditEntry {
  organizationId: string;
  userId: string;
  action: string;
  oldData: unknown;
  newData: unknown;
}

interface TablesOfOtherModules {
  auditLog: { findMany(args: unknown): Promise<AuditEntry[]> };
  jobOutbox: {
    findMany(args: unknown): Promise<{ job: string; envelope: unknown }[]>;
  };
}

// WHY: these models exist only with the audit-logs and jobs modules; projects without them still type-check.
const otherModules = prisma as unknown as TablesOfOtherModules;

const signedIn = new AsyncLocalStorage<Headers>();

export type FlagTable =
  "feature_flag_values" | "feature_flag_organization_values";

export function currentHeaders(): Headers {
  return signedIn.getStore() ?? new Headers();
}

export function as<T>(person: Headers, work: () => Promise<T>): Promise<T> {
  return signedIn.run(person, work);
}

export async function signIn(
  userId: string,
  activeOrganizationId: string,
  impersonatedBy: string | null = null,
): Promise<Headers> {
  const { id } = await createSession({ userId, activeOrganizationId });
  const { token } = await prisma.session.update({
    where: { id },
    data: { impersonatedBy },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

export async function seedWorld() {
  await dropRefusedCommits();
  await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
  await resetDatabase();
  await prisma.featureFlagValue.deleteMany();
  deliveredEvents.length = 0;
  queue.refuses = false;

  const admin = await createUser({ email: "admin@a.example", role: "admin" });
  const otherAdmin = await createUser({
    email: "other-admin@a.example",
    role: "admin",
  });
  const superadmin = await createUser({
    email: "service@example.com",
    role: "superadmin",
  });
  const ownerB = await createUser({ email: "owner@b.example" });
  const memberB = await createUser({ email: "member@b.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: admin.id, role: "owner" },
      { userId: otherAdmin.id, role: "member" },
    ],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [
      { userId: ownerB.id, role: "owner" },
      { userId: memberB.id, role: "member" },
    ],
  });
  savedFlagValues().forget();

  return {
    adminId: admin.id,
    otherAdminId: otherAdmin.id,
    superadminId: superadmin.id,
    orgA: orgA.id,
    orgB: orgB.id,
    admin: await signIn(admin.id, orgA.id),
    otherAdmin: await signIn(otherAdmin.id, orgA.id),
    superadmin: await signIn(superadmin.id, orgA.id),
    impersonated: await signIn(admin.id, orgA.id, superadmin.id),
    ownerB: await signIn(ownerB.id, orgB.id),
    memberB: await signIn(memberB.id, orgB.id),
    nobody: new Headers(),
  };
}

export type World = Awaited<ReturnType<typeof seedWorld>>;

export function seedAppValue(
  key: string,
  state: string,
  note: string | null = null,
) {
  return prisma.featureFlagValue.create({ data: { key, state, note } });
}

export function seedOrganizationValue(
  organizationId: string,
  key: string,
  enabled: boolean,
) {
  return prisma.featureFlagOrganizationValue.create({
    data: { organizationId, key, enabled },
  });
}

export function appRows() {
  return prisma.featureFlagValue.findMany({
    select: { key: true, state: true, note: true, updatedById: true },
    orderBy: { key: "asc" },
  });
}

export function organizationRows() {
  return withoutTenantScope("test: the values of every organization", () =>
    prisma.featureFlagOrganizationValue.findMany({
      select: {
        organizationId: true,
        key: true,
        enabled: true,
        note: true,
        updatedById: true,
      },
      orderBy: [{ key: "asc" }, { enabled: "desc" }],
    }),
  );
}

export function auditEntries() {
  return withoutTenantScope("test: the entries of every organization", () =>
    otherModules.auditLog.findMany({
      omit: { id: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
  );
}

export async function queuedJobs() {
  const rows = await withoutTenantScope("test: every job in the outbox", () =>
    otherModules.jobOutbox.findMany({ select: { job: true, envelope: true } }),
  );
  return rows.map(({ job, envelope }) => ({
    job,
    payload: (envelope as { payload: unknown }).payload,
  }));
}

export async function everything() {
  return {
    app: await appRows(),
    organizations: await organizationRows(),
    audit: await auditEntries(),
    events: [...deliveredEvents],
    jobs: await queuedJobs(),
  };
}

export async function refuseCommitsOf(table: FlagTable): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE FUNCTION refuse_flag_commit() RETURNS trigger LANGUAGE plpgsql
     AS $$ BEGIN RAISE EXCEPTION 'the commit is refused'; END $$`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE CONSTRAINT TRIGGER refuse_flag_commit
     AFTER INSERT OR UPDATE OR DELETE ON ${table}
     DEFERRABLE INITIALLY DEFERRED
     FOR EACH ROW EXECUTE FUNCTION refuse_flag_commit()`,
  );
}

export async function dropRefusedCommits(): Promise<void> {
  await prisma.$executeRawUnsafe(
    "DROP FUNCTION IF EXISTS refuse_flag_commit() CASCADE",
  );
}

async function untilBothWait(client: Client): Promise<void> {
  const deadline = performance.now() + 4_000;
  while (performance.now() < deadline) {
    await client.query("SELECT pg_stat_clear_snapshot()");
    const { rows } = await client.query<{ waiting: number }>(
      `SELECT count(*)::int AS waiting FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if (rows[0]?.waiting === 2) {
      return;
    }
    await pause(10);
  }
  throw new Error("the two changes did not wait in the database");
}

// WHY: reads still work and every write waits, so both changes have started before one is saved.
export async function bothAtOnce<T>(
  table: FlagTable,
  changes: readonly (() => Promise<T>)[],
): Promise<T[]> {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query(`LOCK TABLE ${table} IN SHARE MODE`);
    const running = Promise.all(changes.map((change) => change()));
    const waited = await untilBothWait(client).then(
      () => undefined,
      (error: unknown) => error,
    );
    await client.query("COMMIT");
    const results = await running;
    if (waited !== undefined) {
      throw waited;
    }
    return results;
  } finally {
    await client.end();
  }
}
