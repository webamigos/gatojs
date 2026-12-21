"use server";

import { revalidatePath } from "next/cache";
import {
  isGlobalAdmin,
  USER_ROLES,
  type UserRole,
} from "@/shared/lib/auth/roles";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { failure } from "@/shared/lib/commands/command-errors";
import type { OperationResult } from "@/shared/types/common";
import {
  ACCOUNT_ACTION_CODES,
  invalidInputCode,
} from "../../contracts/user-suspension.messages";
import { setUserRoleSchema } from "../../contracts/user-role.schemas";
import { applyRole } from "./account-write";
import { resolveAccountAction } from "./resolve-account-action";

type SetUserRoleResult = OperationResult<{ userId: string; role: UserRole }>;

const setUserRole = defineCommand({
  key: "users.set-role",
  blockedWhenImpersonating: true,
  module: "users",
  access: "global-admin",
  input: setUserRoleSchema,
  failureCode: "users.set-role-failed",
  deniedCode: "core.denied",
  invalidInputCode,
  events: ["users.role-changed"],
  run: async ({ userId, role }, context, emit): Promise<SetUserRoleResult> => {
    const resolved = await resolveAccountAction({ userId, context });
    if (!resolved.ok) {
      return failure(resolved.code);
    }
    const actorIsSuperadmin = context.userRole === USER_ROLES.SUPERADMIN;
    if (!actorIsSuperadmin && role === USER_ROLES.SUPERADMIN) {
      return failure(ACCOUNT_ACTION_CODES.superadminTarget);
    }
    const previousRole = resolved.target.role;
    const outcome = await applyRole({
      userId,
      role,
      readRole: previousRole,
      now: new Date(),
      actorIsSuperadmin,
      losesAnAdmin: isGlobalAdmin(previousRole) && !isGlobalAdmin(role),
      onApplied: async (tx) => {
        if (previousRole !== role) {
          await emit(
            "users.role-changed",
            { userId, previousRole, role },
            { tx },
          );
        }
      },
    });
    if (outcome === "last-admin") {
      return failure(ACCOUNT_ACTION_CODES.lastAdmin);
    }
    if (outcome === "lost-write") {
      return failure("users.set-role-failed");
    }
    revalidatePath("/users");
    return { success: true, data: { userId, role } };
  },
});

export async function setUserRoleCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<SetUserRoleResult> {
  return runCommand(setUserRole, input, confirmation);
}
