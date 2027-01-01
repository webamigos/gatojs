import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { prisma } from "@/shared/lib/prisma";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import { DomainError } from "@/shared/utils/error-handling";

export type CatalogClient = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

export type CatalogContext = Pick<OrgContext, "organizationId">;

export function refusal(code: string): DomainError {
  return new DomainError(code, { code });
}

// WHY: a product that starts to use a unit or a rate and a change that is allowed only while
// nobody uses it must not pass each other.
export function lockDictionaries(
  tx: CatalogClient,
  { organizationId }: CatalogContext,
): Promise<void> {
  return lockForOrganization(tx, organizationId, "catalog.dictionaries");
}
