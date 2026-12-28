import { vi } from "vitest";
import {
  backendPid,
  type Tx,
} from "@/features/users/__tests__/lock-interleave-fixture";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { runInJobScope } from "@/shared/lib/jobs/job-scope";
import { createTestJobContext } from "@/shared/lib/jobs/testing";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import {
  runInOrganizationScope,
  runInRequestOrganization,
} from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import type { WorkflowTransition } from "../define-workflow";
import { requestWorkflow } from "./request-workflow-fixture";

export type { Tx };

export interface World {
  anna: string;
  basia: string;
  celina: string;
  support: string;
  orgA: string;
  orgB: string;
}

export async function createWorld(): Promise<World> {
  await resetDatabase();
  const { id: anna } = await createUser({ email: "anna@example.com" });
  const { id: basia } = await createUser({ email: "basia@example.com" });
  const { id: celina } = await createUser({ email: "celina@example.com" });
  const { id: support } = await createUser({
    email: "support@example.com",
    role: "superadmin",
  });
  const { id: orgA } = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: anna, role: "owner" },
      { userId: basia, role: "member" },
    ],
  });
  const { id: orgB } = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: celina, role: "owner" }],
  });
  return { anna, basia, celina, support, orgA, orgB };
}

export interface RequestRow {
  id: string;
  organizationId: string;
}

export async function createRequest(
  organizationId: string,
  inviterId: string,
  status: string,
): Promise<RequestRow> {
  return prisma.invitation.create({
    data: {
      organizationId,
      inviterId,
      status,
      email: "request@example.com",
      role: "member",
    },
    select: { id: true, organizationId: true },
  });
}

export async function statusOf({
  id,
  organizationId,
}: RequestRow): Promise<string> {
  const { status } = await prisma.invitation.findFirstOrThrow({
    where: { id, organizationId },
    select: { status: true },
  });
  return status;
}

export function historyOf(organizationId: string) {
  return prisma.statusChange.findMany({
    where: { organizationId },
    omit: {
      organizationId: true,
      createdAt: true,
      approvalRound: true,
      approvalFor: true,
      keptValues: true,
      importedAuthor: true,
    },
    orderBy: { toStatus: "asc" },
  });
}

export function contextOf(
  userId: string,
  organizationId: string,
  overrides: Partial<OrgContext> = {},
): OrgContext {
  return {
    userId,
    organizationId,
    orgRole: "owner",
    memberRole: "owner",
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
    timezone: "Europe/Warsaw",
    ...overrides,
  };
}

export function jobContextOf(
  organizationId: string,
  {
    actorUserId = null,
    serviceMode = false,
  }: { actorUserId?: string | null; serviceMode?: boolean } = {},
): OrganizationJobContext {
  return {
    ...createTestJobContext({ organizationId, actorUserId, serviceMode }),
    organizationId,
  };
}

export function inRequestOf<T>(
  { organizationId }: { organizationId: string },
  fn: () => Promise<T>,
): Promise<T> {
  return runInRequestOrganization({ organizationId }, fn);
}

export function inJobOf<T>(
  { organizationId }: { organizationId: string },
  fn: () => Promise<T>,
): Promise<T> {
  return runInOrganizationScope(organizationId, () => runInJobScope(fn));
}

export function withApprove(
  overrides: Partial<
    WorkflowTransition<"Invitation", keyof typeof requestWorkflow.statuses>
  >,
): typeof requestWorkflow {
  const { transitions } = requestWorkflow;
  return {
    ...requestWorkflow,
    transitions: {
      ...transitions,
      approve: { ...transitions.approve, ...overrides },
    },
  };
}

async function untilBlocked(
  started: Promise<unknown>,
  areBlocked: () => Promise<boolean>,
): Promise<void> {
  const early: string[] = [];
  started.then(
    (value) => early.push(String(value)),
    (error) => early.push(String(error)),
  );
  await vi.waitFor(
    async () => {
      if (early.length === 0 && !(await areBlocked())) {
        throw new Error("the transition has not reached the lock");
      }
    },
    { timeout: 10_000, interval: 10 },
  );
  if (early.length > 0) {
    throw new Error(`the transition ended without waiting: ${early[0]}`);
  }
}

export function untilWaiting(
  count: number,
  started: Promise<unknown>,
): Promise<void> {
  return untilBlocked(started, async () => {
    const [row] = await prisma.$queryRaw<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting
        FROM pg_stat_activity
       WHERE datname = current_database()
         AND backend_type = 'client backend'
         AND cardinality(pg_blocking_pids(pid)) > 0`;
    return row?.waiting === count;
  });
}

export interface OpenTransaction {
  untilItWaits(started: Promise<unknown>): Promise<void>;
  commit(): Promise<void>;
  rollBack(): Promise<void>;
}

const open: OpenTransaction[] = [];

export async function holdTransaction(
  work: (tx: Tx) => Promise<unknown>,
): Promise<OpenTransaction> {
  const started = Promise.withResolvers<number>();
  const gate = Promise.withResolvers<void>();
  const ended = prisma.$transaction(
    async (tx) => {
      const pid = await backendPid(tx);
      await work(tx);
      started.resolve(pid);
      await gate.promise;
    },
    { maxWait: 15_000, timeout: 30_000 },
  );
  ended.catch(started.reject);
  const pid = await started.promise;
  const held: OpenTransaction = {
    untilItWaits: (started) =>
      untilBlocked(started, async () => {
        const rows = await prisma.$queryRaw<{ pid: number }[]>`
          SELECT pid
            FROM pg_stat_activity
           WHERE datname = current_database()
             AND ${pid}::int = ANY(pg_blocking_pids(pid))`;
        return rows.length === 1;
      }),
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
