import { PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { devtoolsProbe } from "@/shared/lib/devtools/probe";
import {
  authTenantScopeExtension,
  tenantScopeExtension,
} from "@/shared/lib/tenant-scope/tenant-scope-extension";
import { userProfileExtension } from "@/shared/lib/auth/user-profile-prisma-extension";

const globalForPrisma = globalThis as unknown as Partial<PrismaClients>;

function parsePoolMax(): number {
  const n = Number.parseInt(String(process.env.DATABASE_POOL_MAX), 10);
  return Number.isInteger(n) && n > 0 ? n : 10;
}

function createPrismaClients() {
  // WHY: given pool options instead of a Pool, the adapter owns the pool and $disconnect() ends it,
  // so scripts such as admin:create exit right away instead of waiting for idleTimeoutMillis.
  const adapter = new PrismaPg({
    connectionString: process.env.DATABASE_URL,
    max: parsePoolMax(),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 30_000,
  });
  const base = createBaseClient(adapter);
  return {
    prisma: base.$extends(tenantScopeExtension).$extends(userProfileExtension),
    authPrisma: base
      .$extends(authTenantScopeExtension)
      .$extends(userProfileExtension),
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
  const { prisma, authPrisma } = globalForPrisma;
  return prisma && authPrisma ? { prisma, authPrisma } : undefined;
}

const clients = cachedPrismaClients() ?? createPrismaClients();

export const prisma = clients.prisma;

export const authPrisma = clients.authPrisma;

Object.assign(globalForPrisma, clients);
