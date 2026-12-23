import "server-only";

import { unstable_rethrow } from "next/navigation";
import { errorNameOf } from "@/shared/lib/error-name";
import { logger } from "@/shared/lib/logger";
import type { ApiKeyUsageById } from "../contracts/call-log.types";
import { listApiKeyUsageQuery } from "./queries/call-log-queries";

const MAX_WAIT_MS = 2000;

class TimeoutError extends Error {
  name = "TimeoutError";
}

async function withinMaxWait<T>(answer: Promise<T>): Promise<T> {
  const { promise: timeout, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(() => reject(new TimeoutError()), MAX_WAIT_MS);
  try {
    return await Promise.race([answer, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export async function callCountsOrNull(): Promise<ApiKeyUsageById | null> {
  try {
    return await withinMaxWait(listApiKeyUsageQuery());
  } catch (error) {
    unstable_rethrow(error);
    logger.warn("[API] Call counts failed", { err: errorNameOf(error) });
    return null;
  }
}
