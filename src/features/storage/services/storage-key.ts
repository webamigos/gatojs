import { InvalidStorageKeyError, StorageScopeError } from "./storage-errors";

export type StorageScope =
  { kind: "organization"; organizationId: string } | { kind: "global" };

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
  return `${ORGANIZATION_PREFIX}/${scope.organizationId}`;
}

function isValidPath(prefix: string, path: string): boolean {
  return (
    path.split("/").every(isSegment) &&
    Buffer.byteLength(`${prefix}${path}`) <= MAX_KEY_BYTES
  );
}

function isValidKey(
  scope: StorageScope,
  namespace: string,
  path: string,
): boolean {
  const scopeIsValid =
    scope.kind === "global" || isSegment(scope.organizationId);
  return (
    scopeIsValid &&
    NAMESPACE.test(namespace) &&
    isValidPath(`${scopePrefix(scope)}/${namespace}/`, path)
  );
}

export function namespacePrefix(
  scope: StorageScope,
  namespace: string,
): string {
  if (scope.kind === "organization" && !isSegment(scope.organizationId)) {
    throw new StorageScopeError();
  }
  if (!NAMESPACE.test(namespace)) {
    throw new InvalidStorageKeyError();
  }
  return `${scopePrefix(scope)}/${namespace}/`;
}

export function pathPrefix(
  scope: StorageScope,
  namespace: string,
  path: string,
): string {
  const prefix = namespacePrefix(scope, namespace);
  if (!isValidPath(prefix, path)) {
    throw new InvalidStorageKeyError();
  }
  return `${prefix}${path}/`;
}

export function storageKey(
  scope: StorageScope,
  namespace: string,
  path: string,
): string {
  if (!isValidKey(scope, namespace, path)) {
    throw new InvalidStorageKeyError();
  }
  return `${scopePrefix(scope)}/${namespace}/${path}`;
}

function takeFirst(parts: string[]): [string, string[]] {
  return [parts.slice(0, 1).join(), parts.slice(1)];
}

function splitScope(
  parts: string[],
): { scope: StorageScope; rest: string[] } | null {
  const [prefix, ...afterPrefix] = parts;
  if (prefix === GLOBAL_PREFIX) {
    return { scope: globalScope(), rest: afterPrefix };
  }
  if (prefix === ORGANIZATION_PREFIX) {
    const [organizationId, rest] = takeFirst(afterPrefix);
    return { scope: organizationScope({ organizationId }), rest };
  }
  return null;
}

export function parseStorageKey(raw: string): ParsedStorageKey | null {
  const split = splitScope(raw.split("/"));
  if (!split) {
    return null;
  }
  const [namespace, pathSegments] = takeFirst(split.rest);
  const path = pathSegments.join("/");
  if (!isValidKey(split.scope, namespace, path)) {
    return null;
  }
  return { scope: split.scope, namespace, path };
}

export function assertKeyInScope(scope: StorageScope, key: string): void {
  const parsed = parseStorageKey(key);
  if (!parsed) {
    throw new InvalidStorageKeyError();
  }
  if (scopePrefix(parsed.scope) !== scopePrefix(scope)) {
    throw new StorageScopeError();
  }
}
