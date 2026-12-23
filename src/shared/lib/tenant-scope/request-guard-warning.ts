import { logger } from "@/shared/lib/logger";
import type { TenantScopeViolation } from "./tenant-scope";

const REPORTED_WARNINGS_KEY = Symbol.for("gatojs.request-guard-warnings");
const NODE_FILE_PREFIX = "node:";

type GlobalWithReportedWarnings = typeof globalThis & {
  [key: symbol]: unknown;
};

interface RequestGuardWarning {
  model: string;
  operation: string;
  rule: TenantScopeViolation;
  callSite: string | null;
}

const COMMAND_SCOPE_MESSAGES = {
  "command-inside-exit":
    '[TENANT] Command called inside withoutTenantScope. With security.requestTenantGuard "error" the command ends this exit. Put withoutTenantScope(reason, …) around the query inside the command.',
  "command-switches-organization":
    '[TENANT] Command runs for another organization than the scope around it. With security.requestTenantGuard "error" it is refused. Call it outside that scope, or inside withoutTenantScope(reason, …).',
} as const;

type CommandScopeRule = keyof typeof COMMAND_SCOPE_MESSAGES;

interface PrismaHookParams {
  __internalParams: {
    callsite: {
      getLocation(): { fileName: string; lineNumber: number | null };
    };
  };
}

// WHY: the production server bundles this module into several chunks, so every copy must share
// one set on globalThis to log a warning once per process.
function sharedReportedWarnings(): Set<string> {
  const globalStore = globalThis as GlobalWithReportedWarnings;
  const existing = globalStore[REPORTED_WARNINGS_KEY];
  if (existing instanceof Set) {
    return existing as Set<string>;
  }
  const created = new Set<string>();
  globalStore[REPORTED_WARNINGS_KEY] = created;
  return created;
}

function isFirstReport(...parts: readonly string[]): boolean {
  const reported = sharedReportedWarnings();
  const key = JSON.stringify(parts);
  if (reported.has(key)) {
    return false;
  }
  reported.add(key);
  return true;
}

export function warnOutsideRequest({
  model,
  operation,
  rule,
  callSite,
}: RequestGuardWarning): void {
  if (!isFirstReport(model, operation, rule)) {
    return;
  }
  logger.warn("[TENANT] Query outside the organization of the request", {
    code: "TENANT_GUARD_WARNING",
    model,
    operation,
    rule,
    callSite,
  });
}

export function warnCommandScope(
  command: string,
  rule: CommandScopeRule,
): void {
  if (!isFirstReport(command, rule)) {
    return;
  }
  logger.warn(COMMAND_SCOPE_MESSAGES[rule], {
    code: "TENANT_GUARD_WARNING",
    command,
    rule,
  });
}

// WHY: the call site is internal to Prisma and can change its shape in any release; a warning
// without a location is better than a query that fails because of the warning.
export function readCallSite(params: unknown): string | null {
  try {
    const { callsite } = (params as PrismaHookParams).__internalParams;
    const { fileName, lineNumber } = callsite.getLocation();
    if (
      typeof lineNumber !== "number" ||
      fileName.startsWith(NODE_FILE_PREFIX)
    ) {
      return null;
    }
    return `${fileName}:${lineNumber}`;
  } catch {
    return null;
  }
}
