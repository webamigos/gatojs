import { InvalidStorageKeyError, StorageScopeError } from "./storage-errors";

export type StorageScope =
  | { kind: "organization"; organizationId: string }
  | { kind: "global" };

export type ParsedStorageKey = {
  scope: StorageScope;
  namespace: string;
  path: string;
};

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const NAMESPACE = /^[a-z][a-z0-9-]{0,62}$/;
const MAX_SEGMENT_LENGTH = 128;
const MAX_KEY_BYTES = 1024;
const ORGANIZATION_PREFIX = "orgs";
const GLOBAL_PREFIX = "global";

export function organizationScope(context: {
  organizationId: string;
}): StorageScope {
  return { kind: "organization", organizationId: context.organizationId };
}

export function globalScope(): StorageScope {
  return { kind: "global" };
}

function isSegment(value: string): boolean {
  return value.length <= MAX_SEGMENT_LENGTH && SEGMENT.test(value);
}

function scopePrefix(scope: StorageScope): string {
  if (scope.kind === "global") {
    return GLOBAL_PREFIX;
  }
  if (!isSegment(scope.organizationId)) {
    throw new InvalidStorageKeyError();
  }
  return `${ORGANIZATION_PREFIX}/${scope.organizationId}`;
}

export function storageKey(
  scope: StorageScope,
  namespace: string,
  path: string,
): string {
  if (!NAMESPACE.test(namespace) || !path.split("/").every(isSegment)) {
    throw new InvalidStorageKeyError();
  }
  const key = `${scopePrefix(scope)}/${namespace}/${path}`;
  if (Buffer.byteLength(key) > MAX_KEY_BYTES) {
    throw new InvalidStorageKeyError();
  }
  return key;
}

function splitScope(
  parts: string[],
): { scope: StorageScope; rest: string[] } | null {
  const [prefix, ...afterPrefix] = parts;
  if (prefix === GLOBAL_PREFIX) {
    return { scope: globalScope(), rest: afterPrefix };
  }
  if (prefix === ORGANIZATION_PREFIX && afterPrefix.length > 0) {
    const [organizationId, ...rest] = afterPrefix;
    return { scope: organizationScope({ organizationId }), rest };
  }
  return null;
}

export function parseStorageKey(raw: string): ParsedStorageKey | null {
  const split = splitScope(raw.split("/"));
  if (!split || split.rest.length < 2) {
    return null;
  }
  const [namespace, ...pathSegments] = split.rest;
  const path = pathSegments.join("/");
  try {
    if (storageKey(split.scope, namespace, path) !== raw) {
      return null;
    }
  } catch (error) {
    if (error instanceof InvalidStorageKeyError) {
      return null;
    }
    throw error;
  }
  return { scope: split.scope, namespace, path };
}

export function assertKeyInScope(scope: StorageScope, key: string): void {
  const parsed = parseStorageKey(key);
  if (!parsed) {
    throw new InvalidStorageKeyError();
  }
  const sameScope =
    scope.kind === "global"
      ? parsed.scope.kind === "global"
      : parsed.scope.kind === "organization" &&
        parsed.scope.organizationId === scope.organizationId;
  if (!sameScope) {
    throw new StorageScopeError();
  }
}
