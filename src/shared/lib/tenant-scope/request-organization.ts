import { AsyncLocalStorage } from "node:async_hooks";
import { currentOrganizationScope } from "./organization-scope";
import {
  currentTenantScopeBypass,
  runOutsideTenantScopeBypass,
} from "./tenant-scope-bypass";

export interface RequestOrganization {
  organizationId: string;
}

type RequestOrganizationReader = () => string | undefined;

const REQUEST_ORGANIZATION_KEY = Symbol.for("gatojs.request-organization");
const READERS_KEY = Symbol.for("gatojs.request-organization.readers");

type GlobalWithRequestStores = typeof globalThis & { [key: symbol]: unknown };

// WHY: the production server bundles this module into several chunks, so every copy must share
// one store and one set of readers on globalThis, like the organization scope of a job.
function sharedRequestStorage(): AsyncLocalStorage<string> {
  const globalStore = globalThis as GlobalWithRequestStores;
  const existing = globalStore[REQUEST_ORGANIZATION_KEY];
  if (existing instanceof AsyncLocalStorage) {
    return existing as AsyncLocalStorage<string>;
  }
  const created = new AsyncLocalStorage<string>();
  globalStore[REQUEST_ORGANIZATION_KEY] = created;
  return created;
}

function sharedReaders(): Set<RequestOrganizationReader> {
  const globalStore = globalThis as GlobalWithRequestStores;
  const existing = globalStore[READERS_KEY];
  if (existing instanceof Set) {
    return existing as Set<RequestOrganizationReader>;
  }
  const created = new Set<RequestOrganizationReader>();
  globalStore[READERS_KEY] = created;
  return created;
}

export function registerRequestOrganizationReader(
  reader: RequestOrganizationReader,
): void {
  sharedReaders().add(reader);
}

function readRegisteredOrganization(): string | undefined {
  for (const reader of sharedReaders()) {
    const organizationId = reader();
    if (organizationId !== undefined) {
      return organizationId;
    }
  }
  return undefined;
}

export function currentRequestOrganization(): string | undefined {
  if (currentTenantScopeBypass() !== undefined) {
    return undefined;
  }
  return sharedRequestStorage().getStore() ?? readRegisteredOrganization();
}

function assertOrganizationId(organizationId: string): void {
  if (organizationId.trim() === "") {
    throw new Error("runInRequestOrganization needs an organization id");
  }
}

export async function openRequestScopeWithoutSwitchCheck<T>(
  organizationId: string,
  fn: () => Promise<T>,
): Promise<T> {
  assertOrganizationId(organizationId);
  return sharedRequestStorage().run(organizationId, () =>
    runOutsideTenantScopeBypass(fn),
  );
}

export async function runInRequestOrganization<T>(
  { organizationId }: RequestOrganization,
  fn: () => Promise<T>,
): Promise<T> {
  assertOrganizationId(organizationId);
  const current = currentOrganizationScope() ?? currentRequestOrganization();
  if (current !== undefined && current !== organizationId) {
    throw new Error(
      "runInRequestOrganization cannot switch the organization. Use withoutTenantScope(reason, …) first.",
    );
  }
  return openRequestScopeWithoutSwitchCheck(organizationId, fn);
}
