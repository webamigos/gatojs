import { getOrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import type { ConnectedApp } from "../../contracts/connect.types";
import { displayClientName } from "../client-display-name";
import { desktopAppAt } from "../desktop-apps";

function onlyValue<T>(values: readonly T[]): T | null {
  const [first, ...others] = new Set(values);
  return first === undefined || others.length > 0 ? null : first;
}

export async function getMyConnections(): Promise<ConnectedApp[]> {
  const { userId, organizationId } = await getOrgContext();
  const [consents, activities] = await Promise.all([
    prisma.oauthConsent.findMany({
      where: { userId, referenceId: organizationId },
      distinct: ["clientId"],
      orderBy: { createdAt: "desc" },
      select: {
        clientId: true,
        scopes: true,
        createdAt: true,
        client: { select: { name: true, redirectUris: true } },
      },
    }),
    prisma.mcpGrantActivity.findMany({
      where: { userId, organizationId },
      select: { clientId: true, lastUsedAt: true },
    }),
  ]);
  const lastUses = new Map(
    activities.map(({ clientId, lastUsedAt }) => [clientId, lastUsedAt]),
  );
  return consents.map(({ clientId, scopes, createdAt, client }) => ({
    clientId,
    clientName: displayClientName(client.name),
    redirectHost: onlyValue(
      client.redirectUris.map((uri) => new URL(uri).host),
    ),
    desktopApp: onlyValue(client.redirectUris.map(desktopAppAt)),
    scopes,
    connectedAt: createdAt,
    lastUsedAt: lastUses.get(clientId) ?? null,
  }));
}
