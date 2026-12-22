"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/shared/lib/prisma";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { failure } from "@/shared/lib/commands/command-errors";
import { MAX_STORED_ROLE_LENGTH } from "@/shared/lib/events/core-events";
import type { OperationResult } from "@/shared/types/common";
import type { UsersErrorCode } from "../../contracts/error-codes";
import { invalidInputCode } from "../../contracts/user-suspension.messages";
import { setOrganizationRoleSchema } from "../../contracts/user-account.schemas";
import { storedRoleIncludesOwner } from "@/shared/lib/auth/roles";
import { lockOrganizationAgainstDelete } from "./row-locks";
import { globalAdminMayAssign } from "../../contracts/organization-role-rule";

type SetOrganizationRoleResult = OperationResult<{
  userId: string;
  role: string;
}>;

type RoleChange =
  | { outcome: "refused"; code: UsersErrorCode }
  | { outcome: "unchanged" }
  | { outcome: "changed" };

const setOrganizationRole = defineCommand({
  key: "users.set-organization-role",
  blockedWhenImpersonating: true,
  module: "users",
  access: "global-admin",
  input: setOrganizationRoleSchema,
  failureCode: "users.set-organization-role-failed",
  deniedCode: "core.denied",
  invalidInputCode,
  events: ["organizations.member-role-changed"],
  run: async (
    { userId, role },
    context,
    emit,
  ): Promise<SetOrganizationRoleResult> => {
    const change = await prisma.$transaction(
      async (tx): Promise<RoleChange> => {
        // WHY: the event locks the organization; after the member row that could deadlock
        // with a delete of the organization, which locks them in the opposite order.
        await lockOrganizationAgainstDelete(tx, context.organizationId);
        const membership = await tx.member.findFirst({
          where: { userId, organizationId: context.organizationId },
          select: { id: true, role: true },
        });
        if (!membership) {
          return { outcome: "refused", code: "users.not-a-member" };
        }
        if (storedRoleIncludesOwner(membership.role)) {
          return { outcome: "refused", code: "users.owner-role-locked" };
        }
        if (membership.role.length > MAX_STORED_ROLE_LENGTH) {
          return {
            outcome: "refused",
            code: "users.set-organization-role-failed",
          };
        }
        if (
          !globalAdminMayAssign({
            requestedRole: role,
            targetCurrentRole: membership.role,
            actorRole: context.userRole,
          })
        ) {
          return { outcome: "refused", code: "users.role-not-assignable" };
        }
        if (membership.role === role) {
          return { outcome: "unchanged" };
        }
        const { count } = await tx.member.updateMany({
          where: {
            id: membership.id,
            organizationId: context.organizationId,
            role: membership.role,
          },
          data: { role },
        });
        if (count === 0) {
          return {
            outcome: "refused",
            code: "users.set-organization-role-failed",
          };
        }
        await emit(
          "organizations.member-role-changed",
          {
            memberId: membership.id,
            userId,
            previousRole: membership.role,
            role,
          },
          { tx },
        );
        return { outcome: "changed" };
      },
    );

    if (change.outcome === "refused") {
      return failure(change.code);
    }
    revalidatePath("/users");
    return { success: true, data: { userId, role } };
  },
});

export async function setOrganizationRoleCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<SetOrganizationRoleResult> {
  return runCommand(setOrganizationRole, input, confirmation);
}
