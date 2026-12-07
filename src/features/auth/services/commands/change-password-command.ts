"use server";

import { headers } from "next/headers";
import { auth } from "@/shared/lib/auth";
import {
  failure,
  translateActionResult,
} from "@/shared/lib/commands/command-errors";
import type { OperationResult } from "@/shared/types/common";
import { handleCommandError } from "@/shared/utils/error-handling";

type ChangePasswordResult = OperationResult;

export async function changePasswordCommand(
  currentPassword: string,
  newPassword: string,
): Promise<ChangePasswordResult> {
  return translateActionResult(
    await changePassword(currentPassword, newPassword),
  );
}

async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<ChangePasswordResult> {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return failure("core.session-expired");
    }

    await auth.api.changePassword({
      body: {
        currentPassword,
        newPassword,
        revokeOtherSessions: false,
      },
      headers: await headers(),
    });

    return { success: true };
  } catch (error) {
    return handleCommandError(error, { code: "auth.password-change-failed" });
  }
}
