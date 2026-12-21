"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/shared/lib/prisma";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { updateOrganizationTimezoneSchema } from "../../contracts/organization-timezone.schemas";

type UpdateTimezoneResult = OperationResult<{ timezone: string | null }>;

const updateTimezone = defineCommand({
  key: "organizations.update-timezone",
  module: "organizations",
  access: "member",
  permission: "organizations.manage-settings",
  input: updateOrganizationTimezoneSchema,
  failureCode: "organizations.timezone-failed",
  deniedCode: "organizations.timezone-denied",
  invalidInputCode: () => "organizations.timezone-invalid",
  events: ["organizations.timezone-changed"],
  run: async ({ timezone }, context, emit): Promise<UpdateTimezoneResult> => {
    const { timezone: previous } = await prisma.organization.findUniqueOrThrow({
      where: { id: context.organizationId },
      select: { timezone: true },
    });
    if (previous === timezone) {
      return { success: true, data: { timezone } };
    }
    await prisma.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id: context.organizationId },
        data: { timezone },
      });
      await emit(
        "organizations.timezone-changed",
        { previous, timezone },
        { tx },
      );
    });
    revalidatePath("/organization");
    return { success: true, data: { timezone } };
  },
});

export async function updateOrganizationTimezoneCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<UpdateTimezoneResult> {
  return runCommand(updateTimezone, input, confirmation);
}
