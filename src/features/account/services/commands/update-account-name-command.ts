"use server";

import { headers } from "next/headers";
import { auth } from "@/shared/lib/auth";
import { forwardAuthCookies } from "@/shared/lib/auth/forward-auth-cookies";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { accountNameSchema } from "../../contracts/account.schemas";

type UpdateAccountNameResult = OperationResult<{ name: string }>;

const updateAccountName = defineCommand({
  key: "account.update-name",
  module: "account",
  access: "self",
  blockedWhenImpersonating: false,
  input: accountNameSchema,
  failureCode: "account.name-save-failed",
  invalidInputCode: () => "account.name-invalid",
  run: async ({ name }, context): Promise<UpdateAccountNameResult> => {
    const stored = await prisma.user.findUnique({
      where: { id: context.userId },
      select: { name: true },
    });
    if (stored?.name === name) {
      return { success: true, data: { name } };
    }
    const response = await auth.api.updateUser({
      body: { name },
      headers: await headers(),
      returnHeaders: true,
    });
    await forwardAuthCookies(response.headers);
    return { success: true, data: { name } };
  },
});

export async function updateAccountNameCommand(
  input: unknown,
): Promise<UpdateAccountNameResult> {
  return runCommand(updateAccountName, input, undefined);
}
