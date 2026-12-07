"use server";

import { headers } from "next/headers";
import { auth } from "@/shared/lib/auth";
import { requireModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import {
  failure,
  translateActionResult,
} from "@/shared/lib/commands/command-errors";
import type { OperationResult } from "@/shared/types/common";
import { handleCommandError } from "@/shared/utils/error-handling";
import { accountNameSchema } from "../../contracts/account.schemas";
import { forwardAuthCookies } from "../forward-auth-cookies";

type UpdateAccountNameResult = OperationResult<{ name: string }>;

export async function updateAccountNameCommand(
  input: unknown,
): Promise<UpdateAccountNameResult> {
  return translateActionResult(await updateAccountName(input));
}

async function updateAccountName(
  input: unknown,
): Promise<UpdateAccountNameResult> {
  try {
    requireModuleEnabled("account");

    const parsed = accountNameSchema.safeParse(input);
    if (!parsed.success) {
      return failure("account.name-invalid");
    }

    const requestHeaders = await headers();
    const session = await auth.api.getSession({ headers: requestHeaders });
    if (!session) {
      return failure("core.session-expired");
    }

    const { name } = parsed.data;
    const response = await auth.api.updateUser({
      body: { name },
      headers: requestHeaders,
      returnHeaders: true,
    });
    await forwardAuthCookies(response.headers);

    return { success: true, data: { name } };
  } catch (error) {
    return handleCommandError(error, { code: "account.name-save-failed" });
  }
}
