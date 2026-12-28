import { Prisma, PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { archiveExtension } from "@/shared/lib/archive/archive-extension";
import { devtoolsProbe } from "@/shared/lib/devtools/probe";
import { logger } from "@/shared/lib/logger";
import { prismaFingerprint } from "@/shared/lib/prisma-fingerprint";
import {
  authTenantScopeExtension,
  tenantScopeExtension,
} from "@/shared/lib/tenant-scope/tenant-scope-extension";
import { userProfileExtension } from "@/shared/lib/auth/user-profile-prisma-extension";

const globalForPrisma = globalThis as unknown as Partial<
  PrismaClients & { prismaFingerprint: string }
>;

function parsePoolMax(): number {
  const n = Number.parseInt(String(process.env.DATABASE_POOL_MAX), 10);
  return Number.isInteger(n) && n > 0 ? n : 10;
}

function createPrismaClients() {
  const clientDatabaseUrl = process.env.DATABASE_URL;
  // WHY: given pool options instead of a Pool, the adapter owns the pool and $disconnect() ends it,
  // so scripts such as admin:create exit right away instead of waiting for idleTimeoutMillis.
  const adapter = new PrismaPg({
    connectionString: clientDatabaseUrl,
    max: parsePoolMax(),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 30_000,
  });
  const base = createBaseClient(adapter);
  return {
    prisma: base
      .$extends(archiveExtension)
      .$extends(tenantScopeExtension)
      .$extends(userProfileExtension),
    authPrisma: base
      .$extends(authTenantScopeExtension)
      .$extends(userProfileExtension),
    clientDatabaseUrl,
  };
}

function parseParams(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function createBaseClient(adapter: PrismaPg) {
  if (process.env.NODE_ENV !== "development") {
    return new PrismaClient({ adapter, errorFormat: "minimal" });
  }
  const base = new PrismaClient({
    adapter,
    log: [{ emit: "event", level: "query" }],
  });
  base.$on("query", (event) => {
    devtoolsProbe.record("query", () => ({
      sql: event.query,
      durationMs: event.duration,
      target: event.target,
      params: parseParams(event.params),
    }));
  });
  return base;
}

type PrismaClients = ReturnType<typeof createPrismaClients>;

function cachedPrismaClients(): PrismaClients | undefined {
  const { prisma, authPrisma, clientDatabaseUrl } = globalForPrisma;
  return prisma && authPrisma
    ? { prisma, authPrisma, clientDatabaseUrl }
    : undefined;
}

function closeInBackground({ prisma }: PrismaClients): void {
  prisma.$disconnect().catch((error: unknown) => {
    logger.warn("Could not close the previous database client", { error });
  });
}

// WHY: the dev server loads this module again after `prisma generate`, and a cached client does not
// know the new models. The names are compared, because Next.js can load one generated client twice.
function currentDevelopmentClients(): PrismaClients {
  const fingerprint = prismaFingerprint(Prisma);
  const cached = cachedPrismaClients();
  if (cached && globalForPrisma.prismaFingerprint === fingerprint) {
    return cached;
  }
  const created = createPrismaClients();
  globalForPrisma.prismaFingerprint = fingerprint;
  if (cached) {
    closeInBackground(cached);
  }
  return created;
}

const clients =
  process.env.NODE_ENV === "development"
    ? currentDevelopmentClients()
    : (cachedPrismaClients() ?? createPrismaClients());

export const prisma = clients.prisma;

export const authPrisma = clients.authPrisma;

export const clientDatabaseUrl = clients.clientDatabaseUrl;

Object.assign(globalForPrisma, clients);
