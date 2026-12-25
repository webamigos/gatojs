import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import {
  runForOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import type { Grant, GrantScope } from "../contracts/grant.types";
import { noteUseOfApps } from "./app-use";
import { deletePendingCodes, type TransactionClient } from "./pending-codes";

const DELETE_REASON = "mcp: the connected apps that lose their access";

interface StoredConsent {
  userId: string | null;
  clientId: string;
  referenceId: string | null;
}

function grantsOf(consents: readonly StoredConsent[]): Grant[] {
  const grants = new Map<string, Grant>();
  for (const { userId, clientId, referenceId } of consents) {
    if (userId !== null && isId(referenceId)) {
      const grant = { userId, clientId, organizationId: referenceId };
      grants.set(JSON.stringify(grant), grant);
    }
  }
  return [...grants.values()];
}

async function deleteInTransaction(
  tx: TransactionClient,
  { userId, clientId, organizationId }: GrantScope,
): Promise<Grant[]> {
  const oauthRows = { userId, clientId, referenceId: organizationId };
  const ownRows = { userId, clientId, organizationId };
  // WHY: the update locks the rows, so of two disconnects only one gets them back, and a use that
  // is being recorded either ends before this or finds no consent.
  const consents = await tx.oauthConsent.updateManyAndReturn({
    where: oauthRows,
    data: { updatedAt: new Date() },
    select: { id: true, userId: true, clientId: true, referenceId: true },
  });
  await tx.oauthConsent.deleteMany({
    where: { id: { in: consents.map(({ id }) => id) } },
  });
  await deletePendingCodes(tx, { userId, clientId, organizationId });
  await tx.oauthAccessToken.deleteMany({ where: oauthRows });
  await tx.oauthRefreshToken.deleteMany({ where: oauthRows });
  await tx.mcpConnectSelection.deleteMany({ where: ownRows });
  await tx.mcpGrantActivity.deleteMany({ where: ownRows });
  return grantsOf(consents);
}

export async function deleteGrants(scope: GrantScope): Promise<Grant[]> {
  const { userId, clientId, organizationId } = scope;
  if (!userId && !clientId && !organizationId) {
    throw new Error("deleteGrants needs a user, an app or an organization");
  }
  const run = async () => {
    // WHY: outside the transaction, because many people share the row of an app. Two of them who
    // end their connections at once must not lock each other out and keep a connection alive.
    await noteUseOfApps({
      consents: { some: { userId, clientId, referenceId: organizationId } },
    });
    return prisma.$transaction((tx) => deleteInTransaction(tx, scope));
  };
  return organizationId === undefined
    ? withoutTenantScope(DELETE_REASON, run)
    : runForOrganization(organizationId, DELETE_REASON, run);
}
