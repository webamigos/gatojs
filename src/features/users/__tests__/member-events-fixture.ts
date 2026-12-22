import { AsyncLocalStorage } from "node:async_hooks";
import {
  clearOutbox,
  jobsInstalled,
  queuedProbe,
  queuedProbeRegistry,
} from "@/shared/lib/events/__tests__/queued-probe-registry";
import type { JobRuntime } from "@/shared/lib/jobs/runtime";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { currentRequestOrganization } from "@/shared/lib/tenant-scope/request-organization";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

interface MemberEvent {
  organizationId: string;
  payload: { memberId: string };
}

interface VisibleMember {
  organizationId: string;
  role: string | null;
}

interface ObservedScope {
  at: "enqueue" | "delivery";
  event: string;
  scope: string | undefined;
}

// WHY: taken while the file loads, so the second writer runs as a request of its own, without
// the organization scope or the exit of the removal that triggers it.
const asAnotherRequest = AsyncLocalStorage.snapshot();

export const memberProbe = {
  failAtInsert: 0,
  beforeFirstInsert: null as null | (() => Promise<void>),
  removedUsers: [] as unknown[],
  whileEnqueued: [] as VisibleMember[],
  whileDelivered: [] as VisibleMember[],
  scopes: [] as ObservedScope[],
  reset(): void {
    queuedProbe.reset();
    memberProbe.failAtInsert = 0;
    memberProbe.beforeFirstInsert = null;
    memberProbe.removedUsers.length = 0;
    memberProbe.whileEnqueued.length = 0;
    memberProbe.whileDelivered.length = 0;
    memberProbe.scopes.length = 0;
  },
};

export const currentSession = {
  value: null as null | {
    user: { id: string; role: string };
    session: { id: string; activeOrganizationId: string | null };
  },
};

async function committedMember(
  organizationId: string,
  id: string,
): Promise<VisibleMember> {
  const row = await withoutTenantScope("test: is the member row there", () =>
    prisma.member.findUnique({ where: { id }, select: { role: true } }),
  );
  return { organizationId, role: row?.role ?? null };
}

function observingRuntime(runtime: JobRuntime): JobRuntime {
  return {
    via: "outbox",
    async enqueue(entry, options) {
      const { subject } = entry.envelope.payload as { subject: string };
      memberProbe.scopes.push({
        at: "enqueue",
        event: entry.organizationId ?? "none",
        scope: currentRequestOrganization(),
      });
      memberProbe.whileEnqueued.push(
        await committedMember(entry.organizationId ?? "none", subject),
      );
      if (queuedProbe.inserted === 0) {
        await asAnotherRequest(async () => memberProbe.beforeFirstInsert?.());
      }
      const result = await runtime.enqueue(entry, options);
      if (queuedProbe.inserted === memberProbe.failAtInsert) {
        throw new Error("the enqueue failed");
      }
      return result;
    },
  };
}

function observedAs(id: string) {
  return {
    id,
    run: async (event: unknown) => {
      const { organizationId, payload } = event as MemberEvent;
      memberProbe.scopes.push({
        at: "delivery",
        event: organizationId,
        scope: currentRequestOrganization(),
      });
      memberProbe.whileDelivered.push(
        await committedMember(organizationId, payload.memberId),
      );
    },
  };
}

export function memberEventsRegistry() {
  const registry = queuedProbeRegistry({
    module: "users",
    declared: {},
    subscribedTo: [
      "organizations.member-removed",
      "organizations.member-role-changed",
    ],
    subjectField: "memberId",
  });
  return {
    ...registry,
    jobRuntimes: registry.jobRuntimes.map(observingRuntime),
    moduleSubscribers: [
      ...registry.moduleSubscribers,
      {
        module: "watch",
        value: {
          "users.removed": {
            id: "watch.user-removed",
            run: (event: unknown) => {
              memberProbe.removedUsers.push(event);
            },
          },
          "organizations.member-removed": observedAs("watch.member-removed"),
          "organizations.member-role-changed": observedAs(
            "watch.member-role-changed",
          ),
        },
      },
    ],
  };
}

export interface MemberWorld {
  admin: { id: string };
  superadmin: { id: string };
  u: { id: string };
  orgA: { id: string };
  orgB: { id: string };
  orgC: { id: string };
  memberInA: string;
  memberInB: string;
}

export async function addMember(
  organizationId: string,
  userId: string,
  role: string,
): Promise<string> {
  const { id } = await prisma.member.create({
    data: { organizationId, userId, role },
    select: { id: true },
  });
  return id;
}

export async function resetMemberWorld(): Promise<MemberWorld> {
  memberProbe.reset();
  currentSession.value = null;
  if (jobsInstalled) {
    await clearOutbox();
  }
  await resetDatabase();
  const admin = await createUser({ email: "admin@c.example", role: "admin" });
  const superadmin = await createUser({
    email: "service@gatojs.example",
    role: "superadmin",
  });
  const ownerA = await createUser({ email: "owner@a.example" });
  const ownerB = await createUser({ email: "owner@b.example" });
  const u = await createUser({ email: "u@both.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: ownerA.id, role: "owner" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: ownerB.id, role: "owner" }],
  });
  const orgC = await createOrganization({
    name: "Org C",
    createdAt: new Date("2026-03-01T00:00:00.000Z"),
    members: [{ userId: admin.id, role: "owner" }],
  });
  const memberInA = await addMember(orgA.id, u.id, "member");
  const memberInB = await addMember(orgB.id, u.id, "admin");
  await createSession({ userId: u.id, activeOrganizationId: orgA.id });
  return { admin, superadmin, u, orgA, orgB, orgC, memberInA, memberInB };
}

export async function signInTo(
  user: { id: string },
  role: "admin" | "superadmin",
  organization: { id: string },
): Promise<void> {
  const { id } = await createSession({
    userId: user.id,
    activeOrganizationId: organization.id,
  });
  currentSession.value = {
    user: { id: user.id, role },
    session: { id, activeOrganizationId: organization.id },
  };
}

export async function accountOf(userId: string) {
  return {
    users: await prisma.user.count({ where: { id: userId } }),
    memberships: await prisma.member.count({ where: { userId } }),
    sessions: await prisma.session.count({ where: { userId } }),
  };
}
