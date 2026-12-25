import type { RequestPrincipal } from "@/shared/lib/auth/request-principal";
import { toUserRole } from "@/shared/lib/auth/roles";
import { prisma } from "@/shared/lib/prisma";
import type { TokenConnection } from "../contracts/token-connection.schemas";
import { mayConnect } from "./connect-eligibility";
import { consentGivenBefore } from "./current-consent";

async function grantingUser(
  connection: TokenConnection,
): Promise<{ role: string | null } | null> {
  const grant = await prisma.oauthConsent.findFirst({
    where: {
      ...consentGivenBefore(connection, connection.issuedAtSeconds),
      client: { OR: [{ disabled: false }, { disabled: null }] },
    },
    select: { user: { select: { role: true } } },
  });
  return grant?.user ?? null;
}

export async function resolvePrincipal(
  connection: TokenConnection,
  correlationId: string,
): Promise<RequestPrincipal | null> {
  const { clientId, userId, organizationId, scopes } = connection;
  if (!(await mayConnect(userId, organizationId))) {
    return null;
  }
  const user = await grantingUser(connection);
  return (
    user && {
      channel: "mcp",
      userId,
      organizationId,
      accountRole: toUserRole(user.role),
      credentialId: clientId,
      scopes,
      correlationId,
    }
  );
}
