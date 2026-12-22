import gatoConfig from "@/gato.config";
import { Prisma } from "@/generated/prisma/client";
import { devtoolsProbe } from "@/shared/lib/devtools/probe";
import { logger } from "@/shared/lib/logger";
import { requestTenantGuardOf } from "@/shared/lib/modules/gato-config-security";
import { organizationLockIn } from "./organization-lock";
import { currentOrganizationScope } from "./organization-scope";
import {
  type ScopeDataModel,
  isModelQueryWithinOrganization,
  isRecord,
  readField,
} from "./organization-scope-check";
import { withRelationCardinality } from "./relation-cardinality";
import { readCallSite, warnOutsideRequest } from "./request-guard-warning";
import { currentRequestOrganization } from "./request-organization";
import {
  currentTenantScopeBypass,
  runInTenantScopeBypass,
} from "./tenant-scope-bypass";
import {
  TenantScopeError,
  isTenantScopeSatisfied,
  isTenantScoped,
  type TenantScopeViolation,
} from "./tenant-scope";

const RAW_QUERY_MODEL = "$raw";

type RequestOrganizationLookup = () => string | undefined;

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
  return runInTenantScopeBypass(reason, fn);
}

function recordTenantScope(
  model: string,
  operation: string,
  outcome: "refused" | "bypass" | "warned",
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

function refuseOrWarn(
  model: string,
  operation: string,
  rule: TenantScopeViolation,
  hookParams?: unknown,
): void {
  if (requestTenantGuardOf(gatoConfig) === "error") {
    throw refusal(model, operation, rule);
  }
  recordTenantScope(model, operation, "warned", rule);
  warnOutsideRequest({
    model,
    operation,
    rule,
    callSite: readCallSite(hookParams),
  });
}

interface TenantQueryParams<T> {
  model: string;
  operation: string;
  args: unknown;
  query: (args: unknown) => Promise<T>;
  hookParams?: unknown;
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

function isWithinRequestOrganization<T>(
  { model, operation, args }: TenantQueryParams<T>,
  organizationId: string,
  dataModel: ScopeDataModel | undefined,
): boolean {
  return (
    dataModel !== undefined &&
    isModelQueryWithinOrganization(
      dataModel,
      model,
      operation,
      args,
      organizationId,
      "request",
    )
  );
}

export async function guardTenantQuery<T>(
  params: TenantQueryParams<T>,
  isScoped: (model: string) => boolean = isTenantScoped,
  // WHY: kept as the third positional slot for existing callers; inside a job the data model
  // decides, and outside a job only isScoped did.
  hasOrganization?: (model: string) => boolean,
  dataModel?: ScopeDataModel,
  requestOrganization: RequestOrganizationLookup = currentRequestOrganization,
): Promise<T> {
  const organizationId = currentOrganizationScope();
  if (organizationId !== undefined) {
    return guardOrganizationJobQuery(params, organizationId, dataModel);
  }
  const { model, operation, args, query } = params;
  const isFiltered =
    !isScoped(model) || isTenantScopeSatisfied(operation, args);
  const requested = requestOrganization();
  if (
    isFiltered &&
    requested !== undefined &&
    !isWithinRequestOrganization(params, requested, dataModel)
  ) {
    refuseOrWarn(
      model,
      operation,
      "outside-request-organization",
      params.hookParams,
    );
  }
  if (isFiltered) {
    return query(args);
  }
  const bypass = currentTenantScopeBypass();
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
  requestOrganization: RequestOrganizationLookup = currentRequestOrganization,
): Promise<T> {
  const jobOrganizationId = currentOrganizationScope();
  const organizationId = jobOrganizationId ?? requestOrganization();
  if (organizationId === undefined) {
    return query(args);
  }
  const lock = organizationLockIn(operation, args, organizationId);
  if (lock !== null) {
    return query(lock);
  }
  if (jobOrganizationId !== undefined) {
    throw refusal(RAW_QUERY_MODEL, operation, "raw-query-in-job");
  }
  refuseOrWarn(RAW_QUERY_MODEL, operation, "raw-query-in-request");
  return query(args);
}

interface RawQueryHookParams<A, R> {
  operation: string;
  args: A;
  query: (args: A) => Promise<R>;
}

export function readScopeDataModel(client: unknown): ScopeDataModel {
  const models = readField(readField(client, "_runtimeDataModel"), "models");
  if (!isRecord(models)) {
    throw new Error("tenant-scope needs the Prisma runtime data model");
  }
  return models as ScopeDataModel;
}

function readInlineSchema(client: unknown): string {
  const schema = readField(readField(client, "_engineConfig"), "inlineSchema");
  if (typeof schema !== "string") {
    throw new Error("tenant-scope needs the schema text of the Prisma client");
  }
  return schema;
}

function defineTenantScopeExtension(
  requestOrganization: RequestOrganizationLookup,
) {
  function guardRawQueryHook<A, R>({
    operation,
    args,
    query,
  }: RawQueryHookParams<A, R>): Promise<R> {
    return guardRawQuery(
      operation,
      args,
      (nextArgs) => query(nextArgs as A),
      requestOrganization,
    );
  }

  return Prisma.defineExtension((client) => {
    const dataModel = withRelationCardinality(
      readScopeDataModel(client),
      readInlineSchema(client),
    );
    return client.$extends({
      name: "tenant-scope",
      query: {
        $allModels: {
          $allOperations(params) {
            const { model, operation, args, query } = params;
            return guardTenantQuery(
              {
                model,
                operation,
                args,
                query: (nextArgs) => query(nextArgs as typeof args),
                hookParams: params,
              },
              isTenantScoped,
              undefined,
              dataModel,
              requestOrganization,
            );
          },
        },
        $queryRaw: guardRawQueryHook,
        $executeRaw: guardRawQueryHook,
        $queryRawUnsafe: guardRawQueryHook,
        $executeRawUnsafe: guardRawQueryHook,
        // WHY: Prisma types this key as never without the typedSql preview feature, although the
        // client has the method and calls the hook.
        $queryRawTyped: guardRawQueryHook as never,
      },
    });
  });
}

export const tenantScopeExtension = defineTenantScopeExtension(
  currentRequestOrganization,
);

export const authTenantScopeExtension = defineTenantScopeExtension(
  () => undefined,
);
