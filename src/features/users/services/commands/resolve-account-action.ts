import { getImpersonatedByUserId } from "@/shared/lib/auth/helpers";
import { roleFromStored } from "@/shared/lib/auth/admin-guard";
import { accountActionRefusal } from "@/shared/lib/auth/account-action-policy";
import { isGlobalAdmin, type UserRole } from "@/shared/lib/auth/roles";
import type { CommandContext } from "@/shared/lib/commands/define-command";
import { prisma } from "@/shared/lib/prisma";
import { ACCOUNT_ACTION_CODES } from "../../contracts/user-suspension.messages";

export interface AccountActionTarget {
  id: string;
  email: string;
  role: UserRole;
  banned: boolean | null;
  banExpires: Date | null;
}

export type AccountActionResolution =
  { ok: false; code: string } | { ok: true; target: AccountActionTarget };

const REFUSAL_CODES = {
  self: ACCOUNT_ACTION_CODES.self,
  "superadmin-target": ACCOUNT_ACTION_CODES.superadminTarget,
} as const;

export async function resolveAccountAction(input: {
  userId: string;
  context: CommandContext;
}): Promise<AccountActionResolution> {
  if ((await getImpersonatedByUserId()) !== null) {
    return { ok: false, code: ACCOUNT_ACTION_CODES.impersonating };
  }
  if (!isGlobalAdmin(input.context.userRole)) {
    return { ok: false, code: ACCOUNT_ACTION_CODES.denied };
  }
  const row = await prisma.user.findUnique({
    where: { id: input.userId },
    select: {
      id: true,
      email: true,
      role: true,
      banned: true,
      banExpires: true,
    },
  });
  if (row === null) {
    return { ok: false, code: ACCOUNT_ACTION_CODES.notFound };
  }
  const target: AccountActionTarget = {
    ...row,
    role: roleFromStored(row.role),
  };
  const refusal = accountActionRefusal({
    actorId: input.context.userId,
    actorRole: input.context.userRole,
    targetId: target.id,
    targetRole: target.role,
  });
  if (refusal !== null) {
    return { ok: false, code: REFUSAL_CODES[refusal] };
  }
  return { ok: true, target };
}
