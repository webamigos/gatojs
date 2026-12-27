import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { resolveTargetEnv } from "@gatojs/env";
import { existingCallLog } from "@/shared/lib/call-log/shared-call-log";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { assertIntegrationTargetEnv, assertTestDatabase } from "./database-url";

const TABLES = [
  "invitations",
  "members",
  "organizations",
  "sessions",
  "accounts",
  "verifications",
  "users",
];

const TRUNCATE_ALL = `TRUNCATE TABLE ${TABLES.map((table) => `"${table}"`).join(", ")} RESTART IDENTITY CASCADE`;
const DEADLOCK_DETECTED = "40P01";
const TRUNCATE_TRIES = 5;
const PAUSE_AFTER_DEADLOCK_MS = 100;

// WHY: an insert of the call log and the TRUNCATE lock the same tables in opposite order, so
// an insert that still runs in the background can deadlock with it.
async function writePendingCalls(): Promise<void> {
  const callLog = existingCallLog();
  if (callLog === undefined) {
    return;
  }
  const { buffer, refusals } = callLog;
  refusals.drain().forEach((sum) => buffer.add(sum));
  await buffer.flush();
}

function isDeadlock(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    return false;
  }
  const { driverAdapterError } = (error.meta ?? {}) as {
    driverAdapterError?: { cause?: { originalCode?: string } };
  };
  return driverAdapterError?.cause?.originalCode === DEADLOCK_DETECTED;
}

// WHY: a worker closed by force leaves its job writing, and that job and the TRUNCATE can lock
// the same tables in opposite order. Postgres ends one of the two, so the TRUNCATE tries again.
async function truncateTables(): Promise<void> {
  for (let tryNumber = 1; ; tryNumber += 1) {
    try {
      await prisma.$executeRawUnsafe(TRUNCATE_ALL);
      return;
    } catch (error) {
      if (tryNumber === TRUNCATE_TRIES || !isDeadlock(error)) {
        throw error;
      }
      await pause(PAUSE_AFTER_DEADLOCK_MS);
    }
  }
}

export async function resetDatabase(): Promise<void> {
  assertTestDatabase(process.env.DATABASE_URL ?? "");
  assertIntegrationTargetEnv(resolveTargetEnv(process.env));
  await writePendingCalls();
  await truncateTables();
}

export async function createUser(input: {
  email: string;
  role?: "user" | "admin" | "superadmin";
}): Promise<{ id: string; email: string }> {
  return prisma.user.create({
    data: {
      email: input.email,
      name: input.email.split("@")[0] ?? input.email,
      emailVerified: true,
      role: input.role ?? "user",
    },
    select: { id: true, email: true },
  });
}

export async function createSession(input: {
  userId: string;
  activeOrganizationId: string | null;
}): Promise<{ id: string }> {
  return prisma.session.create({
    data: {
      userId: input.userId,
      token: `token-${randomUUID()}`,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      activeOrganizationId: input.activeOrganizationId,
    },
    select: { id: true },
  });
}

export async function readActiveOrganizationId(
  sessionId: string,
): Promise<string | null> {
  const session = await prisma.session.findUniqueOrThrow({
    where: { id: sessionId },
    select: { activeOrganizationId: true },
  });
  return session.activeOrganizationId;
}

export async function createOrganization(input: {
  name: string;
  createdAt: Date;
  members: Array<{ userId: string; role: "owner" | "admin" | "member" }>;
}): Promise<{ id: string }> {
  return prisma.organization.create({
    data: {
      name: input.name,
      slug: input.name.toLowerCase().replaceAll(" ", "-"),
      createdAt: input.createdAt,
      members: { create: input.members },
    },
    select: { id: true },
  });
}

export async function createInvitation(input: {
  organizationId: string;
  inviterId: string;
  email: string;
  role?: "owner" | "admin" | "member";
  status?: "pending" | "accepted" | "canceled";
  expiresAt: Date;
}): Promise<{ id: string }> {
  return prisma.invitation.create({
    data: {
      organizationId: input.organizationId,
      inviterId: input.inviterId,
      email: input.email,
      role: input.role ?? "member",
      status: input.status ?? "pending",
      expiresAt: input.expiresAt,
    },
    select: { id: true },
  });
}
