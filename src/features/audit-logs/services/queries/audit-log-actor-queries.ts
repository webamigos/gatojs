import "server-only";

import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { containsText } from "@/shared/lib/list/search-text";
import {
  OPTIONS_TO_READ,
  toOptionPage,
  type OptionPage,
} from "@/shared/lib/options/option-page";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { prisma } from "@/shared/lib/prisma";

const MODULE_KEY = "audit-logs";

function toOption({ id, name }: { id: string; name: string }): SelectOption {
  return { value: id, label: name };
}

export async function searchAuditLogActorsQuery(
  search: string | undefined,
): Promise<OptionPage> {
  const { organizationId } = await requireModuleAccess(MODULE_KEY);
  const users = await prisma.user.findMany({
    where: {
      auditLogs: { some: { organizationId } },
      name: search === undefined ? undefined : containsText(search),
    },
    select: { id: true, name: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: OPTIONS_TO_READ,
  });
  return toOptionPage(users.map(toOption));
}

export async function findAuditLogActorQuery(
  userId: string | undefined,
): Promise<SelectOption | null> {
  const { organizationId } = await requireModuleAccess(MODULE_KEY);
  if (userId === undefined) {
    return null;
  }
  const user = await prisma.user.findFirst({
    where: { id: userId, auditLogs: { some: { organizationId } } },
    select: { id: true, name: true },
  });
  return user && toOption(user);
}
