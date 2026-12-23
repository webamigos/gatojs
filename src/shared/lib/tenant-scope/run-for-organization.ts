import { currentOrganizationScope } from "./organization-scope";
import { runInRequestOrganization } from "./request-organization";
import { withoutTenantScope } from "./tenant-scope-extension";

export async function runForOrganization<T>(
  organizationId: string,
  reason: string,
  fn: () => Promise<T>,
): Promise<T> {
  // WHY: a job cannot leave its organization, so its own scope decides what fn may touch.
  if (currentOrganizationScope() !== undefined) {
    return fn();
  }
  return withoutTenantScope(reason, () =>
    runInRequestOrganization({ organizationId }, fn),
  );
}
