import type { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";

type TransactionClient = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

// WHY: a new membership takes a key share lock on its user, which only FOR UPDATE blocks.
export async function lockUser(
  tx: TransactionClient,
  userId: string,
): Promise<void> {
  await withoutTenantScope(
    "users: lock a user row",
    () =>
      tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`,
  );
}

export async function lockOrganizationAgainstDelete(
  tx: TransactionClient,
  organizationId: string,
): Promise<void> {
  await withoutTenantScope(
    "users: lock an organization against its delete",
    () =>
      tx.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId}::uuid FOR KEY SHARE`,
  );
}

export async function lockOrganizationsOfUserAgainstDelete(
  tx: TransactionClient,
  userId: string,
): Promise<void> {
  await withoutTenantScope(
    "users: lock the organizations of a user",
    () =>
      tx.$queryRaw`SELECT id FROM organizations WHERE id IN (SELECT organization_id FROM members WHERE user_id = ${userId}::uuid) ORDER BY id FOR KEY SHARE`,
  );
}

export async function lockMembershipsOfUser(
  tx: TransactionClient,
  userId: string,
): Promise<void> {
  await withoutTenantScope(
    "users: lock the memberships of a user",
    () =>
      tx.$queryRaw`SELECT id FROM members WHERE user_id = ${userId}::uuid ORDER BY id FOR UPDATE`,
  );
}
