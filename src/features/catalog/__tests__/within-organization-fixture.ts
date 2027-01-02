import { getOrgContext, type OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import type { CatalogClient } from "../services/catalog-client";

export async function within<T>(
  work: (db: CatalogClient, context: OrgContext) => Promise<T>,
): Promise<T> {
  const context = await getOrgContext();
  return runInRequestOrganization(context, () =>
    prisma.$transaction((tx) => work(tx, context)),
  );
}
