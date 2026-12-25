import { appName } from "@/shared/lib/app/identity";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { currentRequestPrincipal } from "@/shared/lib/auth/request-principal";
import { prisma } from "@/shared/lib/prisma";
import type { Whoami } from "../../contracts/whoami.schemas";

export async function whoami(): Promise<Whoami> {
  const { userId, organizationId, orgRole, memberRole, timezone } =
    await getOrgContext();
  const [user, organization] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, name: true },
    }),
    prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { id: true, name: true },
    }),
  ]);
  return {
    user,
    organization: { ...organization, timezone },
    role: memberRole ?? orgRole,
    scopes: [...(currentRequestPrincipal()?.scopes ?? [])],
    app: appName(),
  };
}
