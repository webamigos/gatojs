import { requestGuardMode } from "./request-guard-mode";
import { warnCommandScope } from "./request-guard-warning";
import {
  currentRequestOrganization,
  runInRequestOrganization,
} from "./request-organization";
import { currentOrganizationScope } from "./organization-scope";
import {
  currentTenantScopeBypass,
  runInTenantScopeBypass,
} from "./tenant-scope-bypass";

interface CommandOrganization {
  command: string;
  organizationId: string;
}

export async function runCommandInOrganization<T>(
  { command, organizationId }: CommandOrganization,
  fn: () => Promise<T>,
): Promise<T> {
  const runInOwnScope = () => runInRequestOrganization({ organizationId }, fn);
  const isInJob = currentOrganizationScope() !== undefined;
  if (isInJob || requestGuardMode() === "error") {
    return runInOwnScope();
  }
  if (currentTenantScopeBypass() !== undefined) {
    warnCommandScope(command, "command-inside-exit");
    return fn();
  }
  const surrounding = currentRequestOrganization();
  if (surrounding === undefined || surrounding === organizationId) {
    return runInOwnScope();
  }
  warnCommandScope(command, "command-switches-organization");
  return runInTenantScopeBypass(
    "command of another organization in warn mode",
    runInOwnScope,
  );
}
