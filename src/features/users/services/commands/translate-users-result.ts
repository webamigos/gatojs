import { getTranslations } from "next-intl/server";
import { logger } from "@/shared/lib/logger";
import type { OperationResult } from "@/shared/types/common";
import { isUsersMessageKey } from "../../contracts/user-suspension.messages";

export async function translateUsersResult<R extends OperationResult<unknown>>(
  result: R,
): Promise<R> {
  const { error } = result;
  if (result.success || error === undefined || !isUsersMessageKey(error)) {
    return result;
  }
  try {
    const t = await getTranslations("users");
    return { ...result, error: t(error) };
  } catch (err) {
    logger.error("[USERS] Failed to translate command result", {
      key: error,
      err,
    });
    return result;
  }
}
