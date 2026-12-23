import { logger } from "@/shared/lib/logger";

const WARN_INTERVAL_MS = 60_000;

export function createThrottledWarn(
  message: string,
  now: () => number = Date.now,
): (error: unknown) => void {
  let lastWarnAt = Number.NEGATIVE_INFINITY;
  return (error) => {
    const current = now();
    if (current - lastWarnAt < WARN_INTERVAL_MS) {
      return;
    }
    lastWarnAt = current;
    logger.warn(message, {
      error: error instanceof Error ? error.message : String(error),
    });
  };
}
