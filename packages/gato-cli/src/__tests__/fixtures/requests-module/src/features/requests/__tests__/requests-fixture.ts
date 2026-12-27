import { expect, vi } from "vitest";
import type { TransitionInput } from "@/features/workflows/contracts/transition.schemas";
import { availableTransitions } from "@/features/workflows/server";
import { auth } from "@/shared/lib/auth";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import {
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { requestWorkflow } from "../request-workflow";

type GetSession = typeof auth.api.getSession;

export interface Person {
  id: string;
  role: "user" | "superadmin";
}

export interface World {
  anna: Person;
  basia: Person;
  celina: Person;
  support: Person;
  orgA: string;
  orgB: string;
}

function setSession(value: object | null): void {
  vi.spyOn(auth.api, "getSession").mockImplementation(
    (async () => value) as unknown as GetSession,
  );
}

async function person(
  name: string,
  role: Person["role"] = "user",
): Promise<Person> {
  const { id } = await createUser({ email: `${name}@example.com`, role });
  return { id, role };
}

export async function createWorld(): Promise<World> {
  await resetDatabase();
  setSession(null);
  const anna = await person("anna");
  const basia = await person("basia");
  const celina = await person("celina");
  const support = await person("support", "superadmin");
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: anna.id, role: "owner" },
      { userId: basia.id, role: "member" },
    ],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: celina.id, role: "owner" }],
  });
  return { anna, basia, celina, support, orgA: orgA.id, orgB: orgB.id };
}

export async function signInAs(
  { id, role }: Person,
  organizationId: string,
): Promise<void> {
  const session = await createSession({
    userId: id,
    activeOrganizationId: organizationId,
  });
  setSession({
    user: { id, role },
    session: { id: session.id, activeOrganizationId: organizationId },
  });
}

export async function seedRequest(input: {
  organizationId: string;
  number: string;
  title?: string;
  status?: string;
  amount?: number;
  createdById?: string;
  createdAt?: Date;
}): Promise<string> {
  const { id } = await withoutTenantScope("test seed", () =>
    prisma.request.create({
      data: { title: "Seeded", ...input },
      select: { id: true },
    }),
  );
  return id;
}

export async function statusOf(requestId: string): Promise<string | null> {
  const row = await withoutTenantScope("test assertion", () =>
    prisma.request.findUnique({
      where: { id: requestId },
      select: { status: true },
    }),
  );
  return row?.status ?? null;
}

export async function amountOf(requestId: string): Promise<number> {
  const { amount } = await withoutTenantScope("test assertion", () =>
    prisma.request.findUniqueOrThrow({
      where: { id: requestId },
      select: { amount: true },
    }),
  );
  return Number(amount);
}

// WHY: like the page, it gives the signed-in person the round of the values shown now.
export async function approvalOf(requestId: string): Promise<TransitionInput> {
  const context = await getOrgContext();
  const { organizationId } = context;
  const menu = await runInRequestOrganization(context, async () =>
    availableTransitions(
      requestWorkflow,
      context,
      await prisma.request.findFirstOrThrow({
        where: { id: requestId, organizationId },
      }),
    ),
  );
  return {
    recordId: requestId,
    transition: "approve",
    from: "submitted",
    round: menu.find(({ name }) => name === "approve")?.approval?.round,
  };
}

export async function waitForBlockedQueries(expected: number): Promise<void> {
  await vi.waitFor(
    async () => {
      const [row] = await prisma.$queryRaw<{ waiting: number }[]>`
        SELECT count(*)::int AS waiting FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`;
      expect(row?.waiting).toBe(expected);
    },
    { timeout: 10_000, interval: 20 },
  );
}

export function historyOf(requestId: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.statusChange.findMany({
      where: { recordId: requestId },
      select: {
        organizationId: true,
        workflow: true,
        transition: true,
        fromStatus: true,
        toStatus: true,
        reason: true,
        source: true,
        actorUserId: true,
        serviceMode: true,
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
  );
}

export async function savedNumbers(organizationId: string): Promise<string[]> {
  const rows = await withoutTenantScope("test assertion", () =>
    prisma.request.findMany({
      where: { organizationId },
      select: { number: true },
      orderBy: { number: "asc" },
    }),
  );
  return rows.map(({ number }) => number);
}

export async function countersOf(
  organizationId: string,
): Promise<{ key: string; period: string; lastValue: number }[]> {
  return withoutTenantScope("test assertion", () =>
    prisma.numberSequence.findMany({
      where: { organizationId },
      select: { key: true, period: true, lastValue: true },
      orderBy: { period: "asc" },
    }),
  );
}
