import { getImpersonatedByUserId } from "@/shared/lib/auth/helpers";
import { roleFromStored } from "@/shared/lib/auth/admin-guard";
import { accountActionRefusal } from "@/shared/lib/auth/account-action-policy";
import { isGlobalAdmin, type UserRole } from "@/shared/lib/auth/roles";
import type { CommandContext } from "@/shared/lib/commands/define-command";
import { prisma } from "@/shared/lib/prisma";
import {
  ACCOUNT_ACTION_MESSAGES,
  type UsersMessageKey,
} from "../../contracts/user-suspension.messages";

export interface AccountActionTarget {
  id: string;
  email: string;
  role: UserRole;
  banned: boolean | null;
  banExpires: Date | null;
}

export type AccountActionResolution =
  | { ok: false; error: UsersMessageKey }
  | { ok: true; target: AccountActionTarget };

const REFUSAL_MESSAGES = {
  self: ACCOUNT_ACTION_MESSAGES.self,
  "superadmin-target": ACCOUNT_ACTION_MESSAGES.superadminTarget,
} as const;

export async function resolveAccountAction(input: {
  userId: string;
  context: CommandContext;
}): Promise<AccountActionResolution> {
  if ((await getImpersonatedByUserId()) !== null) {
    return { ok: false, error: ACCOUNT_ACTION_MESSAGES.impersonating };
  }
  if (!isGlobalAdmin(input.context.userRole)) {
    return { ok: false, error: ACCOUNT_ACTION_MESSAGES.denied };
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
    return { ok: false, error: ACCOUNT_ACTION_MESSAGES.notFound };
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
    return { ok: false, error: REFUSAL_MESSAGES[refusal] };
  }
  return { ok: true, target };
}
