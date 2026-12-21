"use server";

import { headers } from "next/headers";
import { passwordEnabled } from "@/shared/lib/app/password-enabled";
import { auth } from "@/shared/lib/auth";
import { forwardAuthCookies } from "@/shared/lib/auth/forward-auth-cookies";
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
    const requestHeaders = await headers();
    const session = await auth.api.getSession({ headers: requestHeaders });

    if (!session) {
      return failure("core.session-expired");
    }
    if (!passwordEnabled()) {
      return failure("auth.password-sign-in-disabled");
    }

    const response = await auth.api.changePassword({
      body: {
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      },
      headers: requestHeaders,
      returnHeaders: true,
    });
    await forwardAuthCookies(response.headers);

    return { success: true };
  } catch (error) {
    return handleCommandError(error, { code: "auth.password-change-failed" });
  }
}
