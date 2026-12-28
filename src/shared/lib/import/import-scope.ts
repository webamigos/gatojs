import { AsyncLocalStorage } from "node:async_hooks";

const IMPORT_SCOPE_KEY = Symbol.for("gatojs.import-scope");

type GlobalWithImportScopeStore = typeof globalThis & {
  [key: symbol]: unknown;
};

type AuditWrite = () => Promise<void>;

export interface ImportScope {
  readonly dryRun: boolean;
  eventsDropped: number;
  auditDropped: number;
  readonly auditWrites: AuditWrite[];
}

// WHY: the production server bundles this module into several chunks, so every copy must read
// the scope from one store on globalThis, like the job scope.
function sharedImportScopeStorage(): AsyncLocalStorage<ImportScope> {
  const globalStore = globalThis as GlobalWithImportScopeStore;
  const existing = globalStore[IMPORT_SCOPE_KEY];
  if (existing instanceof AsyncLocalStorage) {
    return existing as AsyncLocalStorage<ImportScope>;
  }
  const created = new AsyncLocalStorage<ImportScope>();
  globalStore[IMPORT_SCOPE_KEY] = created;
  return created;
}

export function currentImport(): ImportScope | undefined {
  return sharedImportScopeStorage().getStore();
}

export function collectAudit(scope: ImportScope, write: AuditWrite): void {
  if (scope.dryRun) {
    scope.auditDropped += 1;
    return;
  }
  scope.auditWrites.push(write);
}

export function dropCollectedAudit(scope: ImportScope): void {
  scope.auditWrites.length = 0;
}

export async function writeCollectedAudit(scope: ImportScope): Promise<void> {
  for (const write of scope.auditWrites.splice(0)) {
    await write();
  }
}

export async function runInImportScope<T>(
  { dryRun }: { dryRun: boolean },
  fn: (scope: ImportScope) => Promise<T>,
): Promise<T> {
  const scope: ImportScope = {
    dryRun,
    eventsDropped: 0,
    auditDropped: 0,
    auditWrites: [],
  };
  try {
    // WHY: Prisma queries are lazy thenables; awaiting inside run() executes them within the scope.
    return await sharedImportScopeStorage().run(
      scope,
      async () => await fn(scope),
    );
  } finally {
    await writeCollectedAudit(scope);
  }
}
