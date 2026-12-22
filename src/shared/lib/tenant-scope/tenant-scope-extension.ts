import { AsyncLocalStorage } from "node:async_hooks";
import { Prisma } from "@/generated/prisma/client";
import { devtoolsProbe } from "@/shared/lib/devtools/probe";
import { logger } from "@/shared/lib/logger";
import { organizationLockIn } from "./organization-lock";
import { currentOrganizationScope } from "./organization-scope";
import {
  type ScopeDataModel,
  isModelQueryWithinOrganization,
  isRecord,
  readField,
} from "./organization-scope-check";
import {
  TenantScopeError,
  isTenantScopeSatisfied,
  isTenantScoped,
  type TenantScopeViolation,
} from "./tenant-scope";

const RAW_QUERY_MODEL = "$raw";

interface TenantScopeBypass {
  reason: string;
}

const BYPASS_STORE_KEY = Symbol.for("gatojs.tenant-scope.bypass");

type GlobalWithBypassStore = typeof globalThis & { [key: symbol]: unknown };

// WHY: the production server bundles this module into several chunks, and the Prisma client on
// globalThis runs the guard of the copy that created it, so every copy must share one bypass store.
function sharedBypassStorage(): AsyncLocalStorage<TenantScopeBypass> {
  const globalStore = globalThis as GlobalWithBypassStore;
  const existing = globalStore[BYPASS_STORE_KEY];
  if (existing instanceof AsyncLocalStorage) {
    return existing as AsyncLocalStorage<TenantScopeBypass>;
  }
  const created = new AsyncLocalStorage<TenantScopeBypass>();
  globalStore[BYPASS_STORE_KEY] = created;
  return created;
}

const bypassStorage = sharedBypassStorage();

export async function withoutTenantScope<T>(
  reason: string,
  fn: () => Promise<T>,
): Promise<T> {
  if (reason.trim() === "") {
    throw new Error("withoutTenantScope wymaga niepustego powodu");
  }
  if (currentOrganizationScope() !== undefined) {
    throw new Error("withoutTenantScope is not allowed in an organization job");
  }
  // WHY: Prisma queries are lazy thenables; awaiting inside run() executes them within the bypass context.
  return bypassStorage.run({ reason }, async () => await fn());
}

function recordTenantScope(
  model: string,
  operation: string,
  outcome: "refused" | "bypass",
  reason: string | null,
): void {
  devtoolsProbe.record("tenant-scope", () => ({
    model,
    operation,
    outcome,
    reason,
  }));
}

function refusal(
  model: string,
  operation: string,
  violation?: TenantScopeViolation,
): TenantScopeError {
  const error = new TenantScopeError(model, operation, violation);
  recordTenantScope(model, operation, "refused", violation ?? null);
  return error;
}

interface TenantQueryParams<T> {
  model: string;
  operation: string;
  args: unknown;
  query: (args: unknown) => Promise<T>;
}

function guardOrganizationJobQuery<T>(
  { model, operation, args, query }: TenantQueryParams<T>,
  organizationId: string,
  dataModel: ScopeDataModel | undefined,
): Promise<T> {
  if (
    dataModel === undefined ||
    !isModelQueryWithinOrganization(
      dataModel,
      model,
      operation,
      args,
      organizationId,
    )
  ) {
    throw refusal(model, operation, "outside-job-organization");
  }
  return query(args);
}

export async function guardTenantQuery<T>(
  params: TenantQueryParams<T>,
  isScoped: (model: string) => boolean = isTenantScoped,
  // WHY: kept as the third positional slot for existing callers; inside a job the data model
  // decides, and outside a job only isScoped did.
  hasOrganization?: (model: string) => boolean,
  dataModel?: ScopeDataModel,
): Promise<T> {
  const organizationId = currentOrganizationScope();
  if (organizationId !== undefined) {
    return guardOrganizationJobQuery(params, organizationId, dataModel);
  }
  const { model, operation, args, query } = params;
  if (!isScoped(model) || isTenantScopeSatisfied(operation, args)) {
    return query(args);
  }
  const bypass = bypassStorage.getStore();
  if (bypass === undefined) {
    throw refusal(model, operation);
  }
  logger.debug("Query without organization filter inside withoutTenantScope", {
    model,
    operation,
    reason: bypass.reason,
  });
  recordTenantScope(model, operation, "bypass", bypass.reason);
  return query(args);
}

export async function guardRawQuery<T>(
  operation: string,
  args: unknown,
  query: (args: unknown) => Promise<T>,
): Promise<T> {
  const organizationId = currentOrganizationScope();
  if (organizationId === undefined) {
    return query(args);
  }
  const lock = organizationLockIn(operation, args, organizationId);
  if (lock === null) {
    throw refusal(RAW_QUERY_MODEL, operation, "raw-query-in-job");
  }
  return query(lock);
}

interface RawQueryHookParams<A, R> {
  operation: string;
  args: A;
  query: (args: A) => Promise<R>;
}

function guardRawQueryHook<A, R>({
  operation,
  args,
  query,
}: RawQueryHookParams<A, R>): Promise<R> {
  return guardRawQuery(operation, args, (nextArgs) => query(nextArgs as A));
}

export function readScopeDataModel(client: unknown): ScopeDataModel {
  const models = readField(readField(client, "_runtimeDataModel"), "models");
  if (!isRecord(models)) {
    throw new Error("tenant-scope needs the Prisma runtime data model");
  }
  return models as ScopeDataModel;
}

export const tenantScopeExtension = Prisma.defineExtension((client) => {
  const dataModel = readScopeDataModel(client);
  return client.$extends({
    name: "tenant-scope",
    query: {
      $allModels: {
        $allOperations({ model, operation, args, query }) {
          return guardTenantQuery(
            {
              model,
              operation,
              args,
              query: (nextArgs) => query(nextArgs as typeof args),
            },
            isTenantScoped,
            undefined,
            dataModel,
          );
        },
      },
      $queryRaw: guardRawQueryHook,
      $executeRaw: guardRawQueryHook,
      $queryRawUnsafe: guardRawQueryHook,
      $executeRawUnsafe: guardRawQueryHook,
    },
  });
});
